import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AxiosResponse } from 'axios';

/**
 * Unit tests for `sendBulkNotification`. `apiClient` is replaced wholesale so
 * no network is involved; each test asserts the exact endpoint and body and —
 * critically — that both directions are validated: an invalid payload is
 * rejected before any request leaves the app, and a malformed response never
 * reaches a component.
 */

vi.mock('../api/apiClient', () => ({
  apiClient: {
    get: vi.fn(),
    post: vi.fn(),
    put: vi.fn(),
    patch: vi.fn(),
    delete: vi.fn(),
    defaults: { baseURL: 'http://localhost:5000/api/v1' },
  },
}));

import { apiClient } from '../api/apiClient';
import { sendBulkNotification } from './notification.service';
import type { SendBulkNotificationPayload } from '../types/notification.types';

const mockedPost = vi.mocked(apiClient.post);

/** Minimal AxiosResponse — the service only ever reads `.data`. */
const ok = (data: unknown): AxiosResponse => ({
  data,
  status: 201,
  statusText: 'Created',
  headers: {},
  config: {} as AxiosResponse['config'],
});

const batchPayload: SendBulkNotificationPayload = {
  audience: { type: 'BATCH', batchId: '11111111-1111-4111-8111-111111111111' },
  title: 'Standup moved',
  message: 'Daily standup is at 10:30 now.',
};

const validResult = { audienceType: 'BATCH', recipientCount: 3, createdCount: 3 };

beforeEach(() => {
  vi.clearAllMocks();
});

describe('sendBulkNotification', () => {
  it('POSTs the payload to /notifications/bulk and returns the parsed summary', async () => {
    mockedPost.mockResolvedValue(ok({ data: validResult }));

    const result = await sendBulkNotification(batchPayload);

    expect(mockedPost).toHaveBeenCalledTimes(1);
    expect(mockedPost).toHaveBeenCalledWith('/notifications/bulk', {
      audience: batchPayload.audience,
      title: 'Standup moved',
      message: 'Daily standup is at 10:30 now.',
    });
    expect(result).toEqual(validResult);
  });

  it('drops an empty link and keeps a provided one', async () => {
    mockedPost.mockResolvedValue(ok({ data: { ...validResult, audienceType: 'USER' } }));

    await sendBulkNotification({ ...batchPayload, link: '' });
    expect(mockedPost).toHaveBeenCalledWith('/notifications/bulk', {
      audience: batchPayload.audience,
      title: 'Standup moved',
      message: 'Daily standup is at 10:30 now.',
    });

    await sendBulkNotification({ ...batchPayload, link: '/notifications' });
    expect(mockedPost).toHaveBeenLastCalledWith('/notifications/bulk', {
      audience: batchPayload.audience,
      title: 'Standup moved',
      message: 'Daily standup is at 10:30 now.',
      link: '/notifications',
    });
  });

  it('sends each audience shape unchanged (BATCH / TEAM / USER)', async () => {
    mockedPost.mockResolvedValue(ok({ data: validResult }));

    await sendBulkNotification({
      ...batchPayload,
      audience: { type: 'TEAM', teamId: '22222222-2222-4222-8222-222222222222' },
    });
    expect(mockedPost).toHaveBeenLastCalledWith(
      '/notifications/bulk',
      expect.objectContaining({
        audience: { type: 'TEAM', teamId: '22222222-2222-4222-8222-222222222222' },
      }),
    );

    await sendBulkNotification({
      ...batchPayload,
      audience: { type: 'USER', userId: '33333333-3333-4333-8333-333333333333' },
    });
    expect(mockedPost).toHaveBeenLastCalledWith(
      '/notifications/bulk',
      expect.objectContaining({
        audience: { type: 'USER', userId: '33333333-3333-4333-8333-333333333333' },
      }),
    );
    expect(mockedPost).toHaveBeenCalledTimes(2);
  });

  it('rejects an invalid payload without touching the network', async () => {
    const overLongTitle = { ...batchPayload, title: 'x'.repeat(121) };

    await expect(sendBulkNotification(overLongTitle)).rejects.toThrow();
    expect(mockedPost).not.toHaveBeenCalled();
  });

  it('rejects an invalid audience id without touching the network', async () => {
    const badId = {
      ...batchPayload,
      audience: { type: 'BATCH' as const, batchId: 'not-a-uuid' },
    };

    await expect(sendBulkNotification(badId)).rejects.toThrow();
    expect(mockedPost).not.toHaveBeenCalled();
  });

  it('rejects a malformed link before the request leaves the app', async () => {
    const badLink = { ...batchPayload, link: 'javascript:alert(1)' };

    await expect(sendBulkNotification(badLink)).rejects.toThrow();
    expect(mockedPost).not.toHaveBeenCalled();
  });

  it('fails on a malformed response envelope instead of passing it on', async () => {
    mockedPost.mockResolvedValue(ok({ data: { audienceType: 'BATCH' } }));

    await expect(sendBulkNotification(batchPayload)).rejects.toThrow();
  });

  it('propagates API errors (e.g. 403 out-of-scope) untouched', async () => {
    const scopeError = Object.assign(new Error('You can only notify users in your assigned batches.'), {
      status: 403,
    });
    mockedPost.mockRejectedValue(scopeError);

    await expect(sendBulkNotification(batchPayload)).rejects.toBe(scopeError);
  });
});
