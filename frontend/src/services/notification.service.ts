import { apiClient } from "../api/apiClient";
import { fetchEventSource } from "@microsoft/fetch-event-source";
import { getAccessToken } from "./auth.service";
import {
    bulkNotificationResultSchema,
    sendBulkNotificationSchema,
} from "../types/notification.types";
import type {
    BulkNotificationResult,
    SendBulkNotificationPayload,
} from "../types/notification.types";

export const fetchNotifications = (page = 1, limit = 10, isRead?: boolean) =>
    apiClient.get(`/notifications`, {
        params: { page, limit, ...(isRead !== undefined && { isRead }) },
    });

export const markNotificationRead = (id: string) =>
    apiClient.patch(`/notifications/${id}`, { isRead: true });

export const deleteNotification = (id: string) =>
    apiClient.delete(`/notifications/${id}`);

/** Envelope produced by the backend's `ApiResponse`. */
interface ApiEnvelope<T> {
    data: T;
}

/**
 * POST /notifications/bulk — send to an entire batch, one team, or a single
 * user, all scoped to the caller on the server (an HR can only reach users
 * inside their assigned batches, team or no team).
 *
 * The payload is validated with the mirrored schema first, so an invalid
 * request never reaches the network; the response summary is parsed the same
 * way before a component sees it.
 */
export async function sendBulkNotification(
    payload: SendBulkNotificationPayload,
): Promise<BulkNotificationResult> {
    // An empty/whitespace-only link means "no link" (the field is optional on
    // the server), so it is dropped before validation instead of failing it.
    const { link, ...rest } = payload;
    const normalized = link && link.trim() ? payload : rest;
    const body = sendBulkNotificationSchema.parse(normalized);
    const { data } = await apiClient.post<ApiEnvelope<unknown>>("/notifications/bulk", body);
    return bulkNotificationResultSchema.parse(data.data);
}


export type StreamNotification = {
    id: string; title: string; message: string;
    isRead: boolean; link: string | null; createdAt: string;
};

export type StreamEvent =
    | { type: "created" | "updated"; notification: StreamNotification }
    | { type: "deleted"; id: string }
    | { type: "resync" };

// tiny event bus
const BUS = "notifications:stream";
export const emitNotificationEvent = (e: StreamEvent) =>
    window.dispatchEvent(new CustomEvent(BUS, { detail: e }));
export const onNotificationEvent = (cb: (e: StreamEvent) => void) => {
    const h = (ev: Event) => cb((ev as CustomEvent<StreamEvent>).detail);
    window.addEventListener(BUS, h);
    return () => window.removeEventListener(BUS, h);
};

class FatalStreamError extends Error { }
class RetryStreamError extends Error { }

export const connectNotificationStream = (onEvent: (e: StreamEvent) => void) => {
    const controller = new AbortController();
    let hasOpened = false;

    fetchEventSource(`${apiClient.defaults.baseURL}/notifications/stream`, {
        signal: controller.signal,
        openWhenHidden: true, // keep the stream alive in background tabs

        // Runs on EVERY (re)connect. `headers:` would freeze the first token.
        fetch: async (input, init) => {
            const headers = new Headers(init?.headers);
            const token = (await (getAccessToken())).accessToken

            if (token) {
                headers.set("Authorization", `Bearer ${token}`);
            }

            return window.fetch(input, {
                ...init,
                headers,
            });
        },

        async onopen(res) {
            if (res.ok && res.headers.get("content-type")?.startsWith("text/event-stream")) {
                if (hasOpened) onEvent({ type: "resync" }); // reconnect: we may have missed events
                hasOpened = true;
                return;
            }
            if (res.status === 401) {
                const body = await res.json().catch(() => null);
                if (body?.errors?.[0]?.code === "TOKEN_EXPIRED") {
                    // await refreshAccessToken();
                    throw new RetryStreamError();
                }
                throw new FatalStreamError(); // SESSION_REVOKED / invalid -> stop
            }
            if (res.status === 429) throw new RetryStreamError(); // too many tabs, try later
            throw new FatalStreamError(); // 403 deactivated, etc.
        },

        onmessage(msg) {
            if (!msg.data) return;
            const data = JSON.parse(msg.data);
            switch (msg.event) {
                case "notification.created": onEvent({ type: "created", notification: data }); break;
                case "notification.updated": onEvent({ type: "updated", notification: data }); break;
                case "notification.deleted": onEvent({ type: "deleted", id: data.notificationId }); break;
            }
        },

        // Server ended the stream (deploy, restart, logout). Throwing makes the lib retry.
        onclose() { throw new RetryStreamError(); },

        onerror(err) {
            if (err instanceof FatalStreamError) throw err; // throwing here = stop for good
            return 3000; // retry in 3s
        },
    });

    return () => controller.abort(); // cleanup
};