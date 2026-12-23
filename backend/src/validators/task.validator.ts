import { z } from "zod";

const uuidSchema = z.string().uuid("Invalid UUID format.");

export const TASK_STATUS_VALUES = [
    "PENDING",
    "TODO",
    "IN_PROGRESS",
    "SUBMITTED",
    "DONE",
] as const;

export const ALLOWED_TASK_MIME_TYPES = [
    "application/pdf",
    "image/jpeg",
    "image/png",
] as const;

export const createTaskUploadUrlSchema = {
    body: z.object({
        contentType: z.enum(ALLOWED_TASK_MIME_TYPES),
    }),
};

export const createSubmissionUploadUrlSchema = {
    params: z.object({
        assignmentId: uuidSchema,
    }),
    body: z.object({
        contentType: z.enum(ALLOWED_TASK_MIME_TYPES),
    }),
};

export const createTaskSchema = {
    body: z
        .object({
            name: z
                .string("Task name is required.")
                .trim()
                .min(2, "Task name must be at least 2 characters.")
                .max(150, "Task name cannot exceed 150 characters."),
            description: z
                .string()
                .trim()
                .max(4000, "Description cannot exceed 4000 characters.")
                .optional(),
            startDate: z
                .string("Start date is required.")
                .datetime({ message: "startDate must be a valid ISO-8601 date." }),
            endDate: z
                .string("End date is required.")
                .datetime({ message: "endDate must be a valid ISO-8601 date." }),
            batchId: uuidSchema,
            teamId: uuidSchema.nullable().optional(),
            internIds: z.array(uuidSchema).optional(),
            // Upload IDs returned by POST /tasks/attachments/upload-url
            attachmentUploadIds: z.array(uuidSchema).max(5).optional().default([]),
        })
        .refine((data) => new Date(data.endDate) >= new Date(data.startDate), {
            message: "endDate must be on or after startDate.",
            path: ["endDate"],
        }),
};

export const updateTaskSchema = {
    params: z.object({
        taskId: uuidSchema,
    }),
    body: z
        .object({
            name: z.string().trim().min(2).max(150).optional(),
            description: z.string().trim().max(4000).nullable().optional(),
            startDate: z.string().datetime().optional(),
            endDate: z.string().datetime().optional(),
        })
        .refine((data) => Object.keys(data).length > 0, {
            message: "Provide at least one field to update.",
        }),
};

export const assignMoreInternsSchema = {
    params: z.object({
        taskId: uuidSchema,
    }),
    body: z.object({
        internIds: z.array(uuidSchema).min(1, "Provide at least one intern ID."),
    }),
};

export const taskIdParamSchema = {
    params: z.object({
        taskId: uuidSchema,
    }),
};

export const taskAttachmentDownloadSchema = {
    params: z.object({
        taskId: uuidSchema,
    }),
    query: z.object({
        key: z.string().min(1, "Attachment key is required."),
    }),
};

export const submissionFileDownloadSchema = {
    params: z.object({
        assignmentId: uuidSchema,
    }),
    query: z.object({
        key: z.string().min(1, "File key is required."),
    }),
};

export const listTasksSchema = {
    query: z.object({
        batchId: uuidSchema.optional(),
        teamId: uuidSchema.optional(),
        status: z.enum(TASK_STATUS_VALUES).optional(),
        search: z.string().trim().optional(),
        page: z.coerce.number().int().min(1).default(1),
        limit: z.coerce.number().int().min(1).max(100).default(20),
    }),
};

export const submitAssignmentSchema = {
    params: z.object({
        assignmentId: uuidSchema,
    }),
    body: z.object({
        status: z
            .enum(["TODO", "IN_PROGRESS", "SUBMITTED"])
            .optional()
            .default("SUBMITTED"),
        repoUrl: z
            .string()
            .url("Provide a valid repository URL.")
            .optional()
            .or(z.literal("")),
        liveUrl: z
            .string()
            .url("Provide a valid live project URL.")
            .optional()
            .or(z.literal("")),
        // Upload IDs returned by POST /tasks/assignments/:assignmentId/upload-url
        submissionUploadIds: z.array(uuidSchema).max(5).optional().default([]),
    }),
};

export const evaluateAssignmentSchema = {
    params: z.object({
        assignmentId: uuidSchema,
    }),
    body: z.object({
        status: z.enum(["DONE", "IN_PROGRESS", "TODO", "PENDING"]),
        score: z.coerce.number().min(0).max(100).optional(),
        feedback: z.string().trim().max(2000).optional(),
    }),
};

export type AllowedTaskContentType = (typeof ALLOWED_TASK_MIME_TYPES)[number];
export type CreateTaskInput = z.infer<typeof createTaskSchema.body>;
export type UpdateTaskInput = z.infer<typeof updateTaskSchema.body>;
export type AssignMoreInternsInput = z.infer<typeof assignMoreInternsSchema.body>;
export type ListTasksQuery = z.infer<typeof listTasksSchema.query>;
export type SubmitAssignmentInput = z.infer<typeof submitAssignmentSchema.body>;
export type EvaluateAssignmentInput = z.infer<typeof evaluateAssignmentSchema.body>;