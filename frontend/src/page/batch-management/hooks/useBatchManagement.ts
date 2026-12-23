import { useCallback, useEffect, useState } from 'react';

import type { ApiClientError } from '../../../api/apiClient';
import { getBatches } from '../../../services/batch.service';
import type { BatchesPage, ListBatchesParams } from '../../../types/batch.types';

interface BatchListState {
  /** `null` until the first response arrives (drives the skeleton). */
  data: BatchesPage | null;
  /** True only while there is nothing to show yet — the first load. */
  isLoading: boolean;
  /** True on every refresh; the previous page stays on screen meanwhile. */
  isFetching: boolean;
  loadError: ApiClientError | null;
  /** Forces a refetch (after a successful create / edit / delete). */
  reload: () => void;
}

/**
 * Batch list loader.
 *
 * Extracts the exact fetch lifecycle `UsersPage` uses: one in-flight request
 * per parameter set (older ones are aborted, so a rapid search can never
 * overwrite a newer result), `isLoading` for the initial skeleton only, and
 * `reload` for mutation-driven refreshes.
 */
export function useBatchManagement(params: ListBatchesParams): BatchListState {
  const [data, setData] = useState<BatchesPage | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isFetching, setIsFetching] = useState(false);
  const [loadError, setLoadError] = useState<ApiClientError | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  const reload = useCallback(() => setReloadKey((key) => key + 1), []);

  useEffect(() => {
    const controller = new AbortController();

    const load = async () => {
      setIsFetching(true);
      setLoadError(null);

      try {
        const result = await getBatches(params, controller.signal);
        setData(result);
      } catch (err) {
        if (controller.signal.aborted) return;
        setLoadError(err as ApiClientError);
      } finally {
        if (!controller.signal.aborted) {
          setIsLoading(false);
          setIsFetching(false);
        }
      }
    };

    void load();

    return () => controller.abort();
  }, [params, reloadKey]);

  return { data, isLoading, isFetching, loadError, reload };
}
