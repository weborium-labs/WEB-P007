import { randomUUID } from "node:crypto";
import {
    CopyObjectCommand,
    DeleteObjectCommand,
    GetObjectCommand,
    HeadObjectCommand,
    PutObjectCommand,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";

import {
    getR2BucketName,
    getR2Client,
} from "../integrations/cloudflare/r2.client.js";
import { prisma } from "../lib/prisma.js";
import { ApiError } from "../utils/ApiError.js";
import type {
    AllowedTaskContentType,
    AssignMoreInternsInput,
    CreateTaskInput,
    EvaluateAssignmentInput,
    ListTasksQuery,
    SubmitAssignmentInput,
    UpdateTaskInput,
} from "../validators/task.validator.js";

export type UserRole = "INTERN" | "HR" | "GPM" | "ADMIN";

interface RequesterContext {
    id: string;
    role: UserRole;
}

const UPLOAD_URL_EXPIRY = 300; // 5 minutes
const DOWNLOAD_URL_EXPIRY = 60; // 1 minute
const MAX_FILE_SIZE = 5 * 1024 * 1024; // 5 MB

const FILE_TYPES: Record<AllowedTaskContentType, string> = {
    "application/pdf": "pdf",
    "image/jpeg": "jpg",
    "image/png": "png",
};

const isAllowedContentType = (
    value: string | undefined,
): value is AllowedTaskContentType => value !== undefined && value in FILE_TYPES;

const matchesFileSignature = (
    contentType: AllowedTaskContentType,
    buffer: Buffer,
): boolean => {
    if (contentType === "application/pdf") {
        return buffer.subarray(0, 5).toString() === "%PDF-";
    }
    if (contentType === "image/jpeg") {
        return buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
    }
    if (contentType === "image/png") {
        return buffer
            .subarray(0, 8)
            .equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
    }
    return false;
};

const encodeCopySource = (bucket: string, key: string): string =>
    [bucket, ...key.split("/")]
        .map((part, index) => (index === 0 ? part : encodeURIComponent(part)))
        .join("/");

const deleteKeySafely = async (key: string): Promise<void> => {
    try {
        await getR2Client().send(
            new DeleteObjectCommand({
                Bucket: getR2BucketName(),
                Key: key,
            }),
        );
    } catch (error) {
        console.error(`Failed to delete R2 object (${key}):`, error);
    }
};

/**
 * Verifies a temporary R2 object (size, MIME, magic bytes) and promotes it
 * to a permanent key. Caller is responsible for deleting temporaryKey after
 * DB commit and deleting permanentKey if the DB transaction fails.
 */
const verifyAndPromoteTempObject = async (
    temporaryKey: string,
    permanentPrefix: string,
    uploadId: string,
): Promise<string> => {
    const client = getR2Client();
    const bucket = getR2BucketName();

    const head = await client.send(
        new HeadObjectCommand({ Bucket: bucket, Key: temporaryKey }),
    );

    if (
        !head.ContentLength ||
        head.ContentLength <= 0 ||
        head.ContentLength > MAX_FILE_SIZE
    ) {
        throw new ApiError(400, "Invalid file size. Maximum allowed is 5 MB.");
    }

    if (!isAllowedContentType(head.ContentType)) {
        throw new ApiError(400, "Unsupported file format. Allowed: PDF, JPG, PNG.");
    }

    const object = await client.send(
        new GetObjectCommand({ Bucket: bucket, Key: temporaryKey }),
    );

    if (!object.Body) {
        throw new ApiError(400, "Uploaded file is empty.");
    }

    const fileBuffer = Buffer.from(await object.Body.transformToByteArray());

    if (!matchesFileSignature(head.ContentType, fileBuffer)) {
        throw new ApiError(400, "File content does not match its declared format.");
    }

    const extension = FILE_TYPES[head.ContentType];
    const permanentKey = `${permanentPrefix}/${uploadId}.${extension}`;

    await client.send(
        new CopyObjectCommand({
            Bucket: bucket,
            Key: permanentKey,
            CopySource: encodeCopySource(bucket, temporaryKey),
            MetadataDirective: "REPLACE",
            ContentType: head.ContentType,
            ContentDisposition: `attachment; filename="attachment-${uploadId}.${extension}"`,
            CacheControl: "private, no-store, max-age=0",
        }),
    );

    return permanentKey;
};

/* -------------------------------------------------- */
/* Authorization helper                               */
/* -------------------------------------------------- */

const assertCanManageScope = async (
    requester: RequesterContext,
    teamId?: string | null,
) => {
    if (requester.role === "ADMIN" || requester.role === "HR") return;

    if (requester.role === "GPM") {
        if (!teamId) {
            throw new ApiError(
                403,
                "Only HR or Admin can create or manage batch-wide tasks.",
            );
        }

        const team = await prisma.team.findUnique({
            where: { id: teamId },
            include: { groupManagers: { select: { id: true } } },
        });

        if (!team) throw new ApiError(404, "Team not found.");

        const managesTeam =
            team.gpmId === requester.id ||
            team.groupManagers.some((gm) => gm.id === requester.id);

        if (!managesTeam) {
            throw new ApiError(403, "You do not manage this team.");
        }
        return;
    }

    throw new ApiError(403, "Insufficient permissions.");
};

const taskInclude = {
    creator: {
        select: { id: true, username: true, email: true, role: true },
    },
    batch: {
        select: { id: true, name: true, isArchived: true },
    },
    team: {
        select: { id: true, name: true, gpmId: true },
    },
    _count: {
        select: { assignments: true },
    },
};

/* -------------------------------------------------- */
/* Step 1: Presigned Upload URLs (Task & Submission)  */
/* -------------------------------------------------- */

export const createTaskAttachmentUploadUrl = async (
    userId: string,
    contentType: AllowedTaskContentType,
) => {
    const uploadId = randomUUID();
    const key = `temporary/tasks/${userId}/${uploadId}`;

    const command = new PutObjectCommand({
        Bucket: getR2BucketName(),
        Key: key,
        ContentType: contentType,
    });

    const uploadUrl = await getSignedUrl(getR2Client(), command, {
        expiresIn: UPLOAD_URL_EXPIRY,
    });

    return {
        uploadId,
        uploadUrl,
        method: "PUT",
        expiresIn: UPLOAD_URL_EXPIRY,
        headers: { "Content-Type": contentType },
    };
};

export const createSubmissionUploadUrl = async (
    assignmentId: string,
    contentType: AllowedTaskContentType,
    requester: RequesterContext,
) => {
    const assignment = await prisma.taskAssignment.findUnique({
        where: { id: assignmentId },
        include: { task: { select: { batch: { select: { isArchived: true } } } } },
    });

    if (!assignment) throw new ApiError(404, "Task assignment not found.");
    if (assignment.task.batch.isArchived) {
        throw new ApiError(400, "Cannot upload files in an archived batch.");
    }
    if (assignment.internId !== requester.id) {
        throw new ApiError(403, "You can only upload files to your own assignment.");
    }
    if (assignment.status === "DONE") {
        throw new ApiError(400, "This task is already evaluated and marked DONE.");
    }

    const uploadId = randomUUID();
    const key = `temporary/submissions/${requester.id}/${assignmentId}/${uploadId}`;

    const command = new PutObjectCommand({
        Bucket: getR2BucketName(),
        Key: key,
        ContentType: contentType,
    });

    const uploadUrl = await getSignedUrl(getR2Client(), command, {
        expiresIn: UPLOAD_URL_EXPIRY,
    });

    return {
        uploadId,
        uploadUrl,
        method: "PUT",
        expiresIn: UPLOAD_URL_EXPIRY,
        headers: { "Content-Type": contentType },
    };
};

/* -------------------------------------------------- */
/* Step 2: Create Task (verify & promote attachments) */
/* -------------------------------------------------- */

export const createTask = async (
    input: CreateTaskInput,
    requester: RequesterContext,
) => {
    const batch = await prisma.batch.findUnique({
        where: { id: input.batchId },
        select: { id: true, isArchived: true },
    });

    if (!batch) throw new ApiError(404, "Batch not found.");
    if (batch.isArchived) {
        throw new ApiError(400, "Cannot create tasks in an archived batch.");
    }

    const teamId = input.teamId || null;
    await assertCanManageScope(requester, teamId);

    if (teamId) {
        const team = await prisma.team.findUnique({
            where: { id: teamId },
            select: { batchId: true },
        });
        if (!team) throw new ApiError(404, "Team not found.");
        if (team.batchId !== input.batchId) {
            throw new ApiError(400, "Selected team does not belong to this batch.");
        }
    }

    // Resolve target interns (individual vs team-wide vs batch-wide)
    const requestedInternIds = input.internIds ? [...new Set(input.internIds)] : [];
    let targetInternIds: string[] = [];

    if (requestedInternIds.length > 0) {
        const validInterns = await prisma.user.findMany({
            where: {
                id: { in: requestedInternIds },
                role: "INTERN",
                activeStatus: true,
                batchId: input.batchId,
            },
            select: { id: true },
        });
        if (validInterns.length !== requestedInternIds.length) {
            throw new ApiError(
                400,
                "One or more selected interns are invalid, inactive, or not in this batch.",
            );
        }
        targetInternIds = validInterns.map((u) => u.id);
    } else if (teamId) {
        const teamInterns = await prisma.user.findMany({
            where: {
                role: "INTERN",
                activeStatus: true,
                internTeams: { some: { id: teamId } },
            },
            select: { id: true },
        });
        targetInternIds = teamInterns.map((u) => u.id);
    } else {
        const batchInterns = await prisma.user.findMany({
            where: {
                role: "INTERN",
                activeStatus: true,
                batchId: input.batchId,
            },
            select: { id: true },
        });
        targetInternIds = batchInterns.map((u) => u.id);
    }

    const uploadIds = [...new Set(input.attachmentUploadIds)];
    const temporaryKeys: string[] = [];
    const permanentKeys: string[] = [];
    let databaseCommitted = false;

    try {
        // Verify and promote every uploaded attachment before DB commit
        for (const uploadId of uploadIds) {
            const tempKey = `temporary/tasks/${requester.id}/${uploadId}`;
            temporaryKeys.push(tempKey);

            const permKey = await verifyAndPromoteTempObject(
                tempKey,
                `tasks/${input.batchId}`,
                uploadId,
            );
            permanentKeys.push(permKey);
        }

        const task = await prisma.$transaction(async (tx) => {
            const createdTask = await tx.task.create({
                data: {
                    name: input.name,
                    description: input.description,
                    startDate: new Date(input.startDate),
                    endDate: new Date(input.endDate),
                    attachments: permanentKeys,
                    assignedBy: requester.id,
                    batchId: input.batchId,
                    teamId,
                },
                include: taskInclude,
            });

            if (targetInternIds.length > 0) {
                await tx.taskAssignment.createMany({
                    data: targetInternIds.map((internId) => ({
                        taskId: createdTask.id,
                        internId,
                        status: "TODO",
                    })),
                    skipDuplicates: true,
                });
            }

            return createdTask;
        });

        databaseCommitted = true;

        // Clean up temporary objects after successful commit
        await Promise.all(temporaryKeys.map((k) => deleteKeySafely(k)));

        return { ...task, assignedCount: targetInternIds.length };
    } catch (error) {
        if (!databaseCommitted && permanentKeys.length > 0) {
            await Promise.all(permanentKeys.map((k) => deleteKeySafely(k)));
        }
        throw error;
    }
};

/* -------------------------------------------------- */
/* Step 3: Intern submits assignment (promote files)  */
/* -------------------------------------------------- */

export const submitAssignment = async (
    assignmentId: string,
    input: SubmitAssignmentInput,
    requester: RequesterContext,
) => {
    const assignment = await prisma.taskAssignment.findUnique({
        where: { id: assignmentId },
        include: { task: { select: { batch: { select: { isArchived: true } } } } },
    });

    if (!assignment) throw new ApiError(404, "Task assignment not found.");
    if (assignment.task.batch.isArchived) {
        throw new ApiError(400, "Cannot submit work in an archived batch.");
    }
    if (assignment.internId !== requester.id) {
        throw new ApiError(403, "You can only update your own task assignment.");
    }
    if (assignment.status === "DONE") {
        throw new ApiError(400, "This task is already evaluated and marked DONE.");
    }

    const uploadIds = [...new Set(input.submissionUploadIds)];
    const temporaryKeys: string[] = [];
    const permanentKeys: string[] = [];
    let databaseCommitted = false;

    try {
        for (const uploadId of uploadIds) {
            const tempKey = `temporary/submissions/${requester.id}/${assignmentId}/${uploadId}`;
            temporaryKeys.push(tempKey);

            const permKey = await verifyAndPromoteTempObject(
                tempKey,
                `submissions/${assignmentId}`,
                uploadId,
            );
            permanentKeys.push(permKey);
        }

        const updated = await prisma.taskAssignment.update({
            where: { id: assignmentId },
            data: {
                status: input.status,
                ...(input.repoUrl !== undefined ? { repoUrl: input.repoUrl || null } : {}),
                ...(input.liveUrl !== undefined ? { liveUrl: input.liveUrl || null } : {}),
                ...(permanentKeys.length > 0
                    ? { submissionFiles: { push: permanentKeys } }
                    : {}),
                ...(input.status === "SUBMITTED" ? { submittedAt: new Date() } : {}),
            },
            include: {
                intern: {
                    select: { id: true, username: true, email: true, photoUrl: true },
                },
            },
        });

        databaseCommitted = true;

        await Promise.all(temporaryKeys.map((k) => deleteKeySafely(k)));

        return updated;
    } catch (error) {
        if (!databaseCommitted && permanentKeys.length > 0) {
            await Promise.all(permanentKeys.map((k) => deleteKeySafely(k)));
        }
        throw error;
    }
};

/* -------------------------------------------------- */
/* Presigned Download URLs (60s expiry, RBAC checked) */
/* -------------------------------------------------- */

export const createTaskAttachmentDownloadUrl = async (
    taskId: string,
    key: string,
    requester: RequesterContext,
) => {
    const task = await prisma.task.findUnique({
        where: { id: taskId },
        include: {
            assignments: {
                where: { internId: requester.id },
                select: { id: true },
            },
        },
    });

    if (!task) throw new ApiError(404, "Task not found.");
    if (!task.attachments.includes(key)) {
        throw new ApiError(404, "Attachment does not belong to this task.");
    }

    if (requester.role === "INTERN") {
        if (task.assignments.length === 0) {
            throw new ApiError(403, "Access denied.");
        }
    } else if (requester.role === "GPM") {
        await assertCanManageScope(requester, task.teamId);
    }

    const extension = key.split(".").pop() ?? "pdf";
    const command = new GetObjectCommand({
        Bucket: getR2BucketName(),
        Key: key,
        ResponseContentDisposition: `attachment; filename="task-attachment.${extension}"`,
        ResponseCacheControl: "private, no-store, max-age=0",
    });

    const downloadUrl = await getSignedUrl(getR2Client(), command, {
        expiresIn: DOWNLOAD_URL_EXPIRY,
    });

    return { downloadUrl, expiresIn: DOWNLOAD_URL_EXPIRY };
};

export const createSubmissionFileDownloadUrl = async (
    assignmentId: string,
    key: string,
    requester: RequesterContext,
) => {
    const assignment = await prisma.taskAssignment.findUnique({
        where: { id: assignmentId },
        include: { task: { select: { teamId: true } } },
    });

    if (!assignment) throw new ApiError(404, "Task assignment not found.");
    if (!assignment.submissionFiles.includes(key)) {
        throw new ApiError(404, "File does not belong to this submission.");
    }

    if (requester.role === "INTERN") {
        if (assignment.internId !== requester.id) {
            throw new ApiError(403, "Access denied.");
        }
    } else if (requester.role === "GPM") {
        await assertCanManageScope(requester, assignment.task.teamId);
    }

    const extension = key.split(".").pop() ?? "pdf";
    const command = new GetObjectCommand({
        Bucket: getR2BucketName(),
        Key: key,
        ResponseContentDisposition: `attachment; filename="submission.${extension}"`,
        ResponseCacheControl: "private, no-store, max-age=0",
    });

    const downloadUrl = await getSignedUrl(getR2Client(), command, {
        expiresIn: DOWNLOAD_URL_EXPIRY,
    });

    return { downloadUrl, expiresIn: DOWNLOAD_URL_EXPIRY };
};

/* -------------------------------------------------- */
/* Read / Update / Assign / Evaluate / Delete         */
/* -------------------------------------------------- */

export const getAllTasks = async (
    query: ListTasksQuery,
    requester: RequesterContext,
) => {
    const { batchId, teamId, status, search, page, limit } = query;
    const skip = (page - 1) * limit;

    const where: Record<string, unknown> = {};
    if (batchId) where.batchId = batchId;
    if (teamId) where.teamId = teamId;
    if (search) where.name = { contains: search, mode: "insensitive" };

    if (requester.role === "INTERN") {
        where.assignments = {
            some: {
                internId: requester.id,
                ...(status ? { status } : {}),
            },
        };
    } else if (requester.role === "GPM") {
        where.team = {
            OR: [
                { gpmId: requester.id },
                { groupManagers: { some: { id: requester.id } } },
            ],
        };
    }

    const [tasks, total] = await Promise.all([
        prisma.task.findMany({
            where,
            include: {
                ...taskInclude,
                ...(requester.role === "INTERN"
                    ? { assignments: { where: { internId: requester.id } } }
                    : {}),
            },
            orderBy: { createdAt: "desc" },
            skip,
            take: limit,
        }),
        prisma.task.count({ where }),
    ]);

    return {
        tasks,
        pagination: { total, page, limit, totalPages: Math.ceil(total / limit) },
    };
};

export const getTaskById = async (
    taskId: string,
    requester: RequesterContext,
) => {
    const task = await prisma.task.findUnique({
        where: { id: taskId },
        include: {
            ...taskInclude,
            assignments: {
                ...(requester.role === "INTERN"
                    ? { where: { internId: requester.id } }
                    : {}),
                include: {
                    intern: {
                        select: { id: true, username: true, email: true, photoUrl: true },
                    },
                },
            },
        },
    });

    if (!task) throw new ApiError(404, "Task not found.");
    if (requester.role === "INTERN" && task.assignments.length === 0) {
        throw new ApiError(403, "This task is not assigned to you.");
    }
    if (requester.role === "GPM") {
        await assertCanManageScope(requester, task.teamId);
    }

    return task;
};

export const updateTask = async (
    taskId: string,
    input: UpdateTaskInput,
    requester: RequesterContext,
) => {
    const existing = await prisma.task.findUnique({
        where: { id: taskId },
        include: { batch: { select: { isArchived: true } } },
    });

    if (!existing) throw new ApiError(404, "Task not found.");
    if (existing.batch.isArchived) {
        throw new ApiError(400, "Cannot modify a task in an archived batch.");
    }

    await assertCanManageScope(requester, existing.teamId);

    const newStart = input.startDate ? new Date(input.startDate) : existing.startDate;
    const newEnd = input.endDate ? new Date(input.endDate) : existing.endDate;
    if (newEnd < newStart) {
        throw new ApiError(400, "endDate must be on or after startDate.");
    }

    return prisma.task.update({
        where: { id: taskId },
        data: {
            ...(input.name ? { name: input.name } : {}),
            ...(input.description !== undefined ? { description: input.description } : {}),
            ...(input.startDate ? { startDate: newStart } : {}),
            ...(input.endDate ? { endDate: newEnd } : {}),
        },
        include: taskInclude,
    });
};

export const assignMoreInterns = async (
    taskId: string,
    input: AssignMoreInternsInput,
    requester: RequesterContext,
) => {
    const task = await prisma.task.findUnique({
        where: { id: taskId },
        select: { id: true, batchId: true, teamId: true },
    });

    if (!task) throw new ApiError(404, "Task not found.");
    await assertCanManageScope(requester, task.teamId);

    const uniqueIds = [...new Set(input.internIds)];
    const interns = await prisma.user.findMany({
        where: {
            id: { in: uniqueIds },
            role: "INTERN",
            activeStatus: true,
            batchId: task.batchId,
        },
        select: { id: true },
    });

    if (interns.length !== uniqueIds.length) {
        throw new ApiError(
            400,
            "One or more interns are invalid or not in this task's batch.",
        );
    }

    const result = await prisma.taskAssignment.createMany({
        data: interns.map((intern) => ({
            taskId: task.id,
            internId: intern.id,
            status: "TODO",
        })),
        skipDuplicates: true,
    });

    return { addedCount: result.count };
};

export const evaluateAssignment = async (
    assignmentId: string,
    input: EvaluateAssignmentInput,
    requester: RequesterContext,
) => {
    const assignment = await prisma.taskAssignment.findUnique({
        where: { id: assignmentId },
        include: { task: { select: { teamId: true } } },
    });

    if (!assignment) throw new ApiError(404, "Task assignment not found.");
    await assertCanManageScope(requester, assignment.task.teamId);

    return prisma.taskAssignment.update({
        where: { id: assignmentId },
        data: {
            status: input.status,
            ...(input.score !== undefined ? { score: input.score } : {}),
            ...(input.feedback !== undefined ? { feedback: input.feedback } : {}),
            evaluatedAt: new Date(),
        },
        include: {
            intern: {
                select: { id: true, username: true, email: true, photoUrl: true },
            },
        },
    });
};

export const deleteTask = async (
    taskId: string,
    requester: RequesterContext,
) => {
    const task = await prisma.task.findUnique({
        where: { id: taskId },
        include: { assignments: { select: { submissionFiles: true } } },
    });

    if (!task) throw new ApiError(404, "Task not found.");
    await assertCanManageScope(requester, task.teamId);

    const allKeys = [
        ...task.attachments,
        ...task.assignments.flatMap((a) => a.submissionFiles),
    ];

    await prisma.task.delete({ where: { id: taskId } });

    await Promise.all(allKeys.map((k) => deleteKeySafely(k)));

    return { id: taskId };
};