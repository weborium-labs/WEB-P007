
import type { Request, Response } from 'express';

import { randomUUID } from 'node:crypto';

const HEARTBEAT_INTERVAL_MS = 25_000;
const MAX_CONNECTIONS_PER_USER = 10;

export interface NotificationStreamNotification {
    id: string;
    title: string;
    message: string;
    isRead: boolean;
    link: string | null;
    createdAt: Date;
}

export type NotificationStreamEvent =
    | {
        event: 'notification.created' | 'notification.updated';
        data: NotificationStreamNotification;
    }
    | {
        event: 'notification.deleted';
        data: { notificationId: string };
    };

interface StreamConnection {
    id: string;
    userId: string;
    sessionId: string | null;
    response: Response;
    heartbeat: NodeJS.Timeout | null;
    closed: boolean;
}

const connections = new Map<string, Map<string, StreamConnection>>();

const getUserConnections = (userId: string) => {
    let userConnections = connections.get(userId);

    if (!userConnections) {
        userConnections = new Map<string, StreamConnection>();
        connections.set(userId, userConnections);
    }

    return userConnections;
};

const removeConnection = (
    connection: StreamConnection,
    mode: 'end' | 'destroy' | 'none' = 'none',
): void => {
    if (connection.closed) return;

    connection.closed = true;

    if (connection.heartbeat) {
        clearInterval(connection.heartbeat);
        connection.heartbeat = null;
    }

    const userConnections = connections.get(connection.userId);

    userConnections?.delete(connection.id);

    if (userConnections?.size === 0) {
        connections.delete(connection.userId);
    }

    if (connection.response.destroyed || connection.response.writableEnded) {
        return;
    }

    if (mode === 'destroy') {
        connection.response.destroy();
    } else if (mode === 'end') {
        connection.response.end();
    }
};

const writeEvent = (
    connection: StreamConnection,
    event: string,
    data: unknown,
): boolean => {
    if (
        connection.closed ||
        connection.response.destroyed ||
        connection.response.writableEnded
    ) {
        removeConnection(connection);
        return false;
    }

    try {
        const frame = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;

        const accepted = connection.response.write(frame);

        // A false return means Node's writable buffer is full.
        // Disconnect the slow client rather than allowing unbounded buffering.
        if (!accepted) {
            removeConnection(connection, 'destroy');
            return false;
        }

        return true;
    } catch {
        removeConnection(connection, 'destroy');
        return false;
    }
};

const writeHeartbeat = (connection: StreamConnection): void => {
    if (
        connection.closed ||
        connection.response.destroyed ||
        connection.response.writableEnded
    ) {
        removeConnection(connection);
        return;
    }

    try {
        const accepted = connection.response.write(': heartbeat\n\n');

        if (!accepted) {
            removeConnection(connection, 'destroy');
        }
    } catch {
        removeConnection(connection, 'destroy');
    }
};

export const canAcceptNotificationConnection = (userId: string): boolean => {
    return (connections.get(userId)?.size ?? 0) < MAX_CONNECTIONS_PER_USER;
};

/**
 * Opens one authenticated SSE connection.
 * Authentication is performed by the existing authenticate middleware
 * before this function is called.
 */
export const openNotificationStream = (
    req: Request,
    res: Response,
    userId: string,
    sessionId: string | null,
): void => {
    const userConnections = getUserConnections(userId);

    const connection: StreamConnection = {
        id: randomUUID(),
        userId,
        sessionId,
        response: res,
        heartbeat: null,
        closed: false,
    };

    res.status(200);

    res.set({
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
        'X-Accel-Buffering': 'no',
    });

    // Disable the response socket timeout for this long-lived connection.
    res.setTimeout(0);

    res.flushHeaders();

    userConnections.set(connection.id, connection);

    res.on('close', () => {
        removeConnection(connection);
    });

    res.on('error', () => {
        removeConnection(connection, 'destroy');
    });

    req.on('aborted', () => {
        removeConnection(connection, 'destroy');
    });

    const established = writeEvent(connection, 'connection.established', {
        connectedAt: new Date().toISOString(),
        heartbeatIntervalMs: HEARTBEAT_INTERVAL_MS,
    });

    if (!established) return;

    connection.heartbeat = setInterval(() => {
        writeHeartbeat(connection);
    }, HEARTBEAT_INTERVAL_MS);

    connection.heartbeat.unref();
};

/**
 * Publishes a notification event to every active connection belonging
 * to the recipient. Delivery is best-effort and never throws into CRUD.
 */
export const publishNotificationEvent = (
    userId: string,
    event: NotificationStreamEvent,
): void => {
    const userConnections = connections.get(userId);

    if (!userConnections?.size) return;

    for (const connection of [...userConnections.values()]) {
        writeEvent(connection, event.event, event.data);
    }
};

/** Close every connection belonging to one device session. */
export const closeSessionNotificationStreams = (
    userId: string,
    sessionId: string,
): void => {
    const userConnections = connections.get(userId);

    if (!userConnections) return;

    for (const connection of [...userConnections.values()]) {
        if (connection.sessionId === sessionId) {
            removeConnection(connection, 'end');
        }
    }
};

/** Close every connection belonging to a user. */
export const closeUserNotificationStreams = (userId: string): void => {
    const userConnections = connections.get(userId);

    if (!userConnections) return;

    for (const connection of [...userConnections.values()]) {
        removeConnection(connection, 'end');
    }
};

/** Close all streams during graceful server shutdown. */
export const closeAllNotificationStreams = (): void => {
    for (const userConnections of [...connections.values()]) {
        for (const connection of [...userConnections.values()]) {
            removeConnection(connection, 'end');
        }
    }

    connections.clear();
};
