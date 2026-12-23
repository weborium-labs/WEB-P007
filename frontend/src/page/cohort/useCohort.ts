import { useCallback, useEffect, useState } from 'react';

import { BATCH_SORT_QUERY } from '../../data/batch.data';
import { getBatches } from '../../services/batch.service';
import type { BatchStaffView } from '../../types/batch.types';

/**
 * Abortable fetch with reload. `loader` must be memoised. Data stays on screen
 * during a reload, and is never shown for a different loader (batch).
 */
export function useAsync<T>(loader: (signal: AbortSignal) => Promise<T>) {
    const [state, setState] = useState<{ source?: unknown; data?: T; error?: unknown }>({});
    const [tick, setTick] = useState(0);

    useEffect(() => {
        const controller = new AbortController();
        loader(controller.signal).then(
            (data) => {
                if (!controller.signal.aborted) setState({ source: loader, data });
            },
            (error: unknown) => {
                if (!controller.signal.aborted) setState({ source: loader, error });
            },
        );
        return () => controller.abort();
    }, [loader, tick]);

    const reload = useCallback(() => {
        setState((s) => ({ ...s, error: undefined }));
        setTick((t) => t + 1);
    }, []);

    const current = state.source === loader;
    return {
        data: current ? state.data : undefined,
        error: current ? state.error : undefined,
        reload,
    };
}

/** Walks every page so the phase tabs can filter the full list. */
export async function loadAllBatches(signal: AbortSignal): Promise<BatchStaffView[]> {
    const items: BatchStaffView[] = [];
    let page = 1;
    let totalPages = 1;
    do {
        const result = await getBatches(
            { page, limit: 10, archived: 'exclude', ...BATCH_SORT_QUERY['start-desc'] },
            signal,
        );
        items.push(...result.items);
        totalPages = result.meta.totalPages;
        page += 1;
    } while (page <= totalPages);
    return items;
}