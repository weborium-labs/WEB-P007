import type { RequestHandler } from 'express';

import { getAuth } from '../middlewares/authenticate.middleware.js';
import { getValidated } from '../middlewares/validate.middleware.js';
import * as taskService from '../services/task.service.js';
import { ApiResponse } from '../utils/ApiResponse.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import type {
    AllowedTaskContentType,
    AssignMoreInternsInput,
    CreateTaskInput,
    EvaluateAssignmentInput,
    ListTasksQuery,
    SubmitAssignmentInput,
    UpdateTaskInput,
} from '../validators/task.validator.js';

function getRequester(req: Parameters<RequestHandler>[0]) {
    const auth = getAuth(req);
    return { id: auth.userId, role: auth.role };
}

export const getTaskAttachmentUploadUrl: RequestHandler = asyncHandler(
    async (req, res) => {
        const { contentType } = getValidated<{ contentType: AllowedTaskContentType }>(
            req,
            'body',
        );
        const requester = getRequester(req);
        const data = await taskService.createTaskAttachmentUploadUrl(
            requester.id,
            contentType,
        );
        return res
            .status(200)
            .json(new ApiResponse(200, data, 'Upload URL generated.'));
    },
);

export const getSubmissionUploadUrl: RequestHandler = asyncHandler(
    async (req, res) => {
        const { assignmentId } = getValidated<{ assignmentId: string }>(
            req,
            'params',
        );
        const { contentType } = getValidated<{ contentType: AllowedTaskContentType }>(
            req,
            'body',
        );
        const requester = getRequester(req);
        const data = await taskService.createSubmissionUploadUrl(
            assignmentId,
            contentType,
            requester,
        );
        return res
            .status(200)
            .json(new ApiResponse(200, data, 'Submission upload URL generated.'));
    },
);

export const createTask: RequestHandler = asyncHandler(async (req, res) => {
    const input = getValidated<CreateTaskInput>(req, 'body');
    const requester = getRequester(req);
    const task = await taskService.createTask(input, requester);
    return res
        .status(201)
        .json(new ApiResponse(201, task, 'Task created and assigned successfully.'));
});

export const getAllTasks: RequestHandler = asyncHandler(async (req, res) => {
    const query = getValidated<ListTasksQuery>(req, 'query');
    const requester = getRequester(req);
    const result = await taskService.getAllTasks(query, requester);
    return res
        .status(200)
        .json(new ApiResponse(200, result, 'Tasks fetched successfully.'));
});

export const getTaskById: RequestHandler = asyncHandler(async (req, res) => {
    const { taskId } = getValidated<{ taskId: string }>(req, 'params');
    const requester = getRequester(req);
    const task = await taskService.getTaskById(taskId, requester);
    return res
        .status(200)
        .json(new ApiResponse(200, task, 'Task fetched successfully.'));
});

export const updateTask: RequestHandler = asyncHandler(async (req, res) => {
    const { taskId } = getValidated<{ taskId: string }>(req, 'params');
    const input = getValidated<UpdateTaskInput>(req, 'body');
    const requester = getRequester(req);
    const task = await taskService.updateTask(taskId, input, requester);
    return res
        .status(200)
        .json(new ApiResponse(200, task, 'Task updated successfully.'));
});

export const assignMoreInterns: RequestHandler = asyncHandler(async (req, res) => {
    const { taskId } = getValidated<{ taskId: string }>(req, 'params');
    const input = getValidated<AssignMoreInternsInput>(req, 'body');
    const requester = getRequester(req);
    const result = await taskService.assignMoreInterns(taskId, input, requester);
    return res
        .status(200)
        .json(new ApiResponse(200, result, 'Intern(s) assigned to task.'));
});

export const submitAssignment: RequestHandler = asyncHandler(async (req, res) => {
    const { assignmentId } = getValidated<{ assignmentId: string }>(req, 'params');
    const input = getValidated<SubmitAssignmentInput>(req, 'body');
    const requester = getRequester(req);
    const assignment = await taskService.submitAssignment(
        assignmentId,
        input,
        requester,
    );
    return res
        .status(200)
        .json(new ApiResponse(200, assignment, 'Task assignment updated.'));
});

export const evaluateAssignment: RequestHandler = asyncHandler(async (req, res) => {
    const { assignmentId } = getValidated<{ assignmentId: string }>(req, 'params');
    const input = getValidated<EvaluateAssignmentInput>(req, 'body');
    const requester = getRequester(req);
    const assignment = await taskService.evaluateAssignment(
        assignmentId,
        input,
        requester,
    );
    return res
        .status(200)
        .json(new ApiResponse(200, assignment, 'Task assignment evaluated.'));
});

export const getTaskAttachmentDownloadUrl: RequestHandler = asyncHandler(
    async (req, res) => {
        const { taskId } = getValidated<{ taskId: string }>(req, 'params');
        const { key } = getValidated<{ key: string }>(req, 'query');
        const requester = getRequester(req);
        const data = await taskService.createTaskAttachmentDownloadUrl(
            taskId,
            key,
            requester,
        );
        return res
            .status(200)
            .json(new ApiResponse(200, data, 'Download URL generated.'));
    },
);

export const getSubmissionFileDownloadUrl: RequestHandler = asyncHandler(
    async (req, res) => {
        const { assignmentId } = getValidated<{ assignmentId: string }>(
            req,
            'params',
        );
        const { key } = getValidated<{ key: string }>(req, 'query');
        const requester = getRequester(req);
        const data = await taskService.createSubmissionFileDownloadUrl(
            assignmentId,
            key,
            requester,
        );
        return res
            .status(200)
            .json(new ApiResponse(200, data, 'Download URL generated.'));
    },
);

export const deleteTask: RequestHandler = asyncHandler(async (req, res) => {
    const { taskId } = getValidated<{ taskId: string }>(req, 'params');
    const requester = getRequester(req);
    const result = await taskService.deleteTask(taskId, requester);
    return res
        .status(200)
        .json(new ApiResponse(200, result, 'Task deleted successfully.'));
});