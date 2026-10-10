import { useCallback, useEffect, useState } from 'react';
import { ApiError, api } from './api';

type Result<T> = { key: string | null; data: T | null; error: ApiError | null };

/**
 * GET a resource; re-fetches when `path` changes or `reload()` is called. Pass null to skip.
 * The previous data stays visible while a new request is in flight.
 */
export function useApi<T>(path: string | null) {
  const [version, setVersion] = useState(0);
  const [result, setResult] = useState<Result<T>>({ key: null, data: null, error: null });
  const key = path === null ? null : `${version}:${path}`;

  useEffect(() => {
    if (path === null) return;
    const controller = new AbortController();
    const requestKey = `${version}:${path}`;
    api<T>(path, { signal: controller.signal })
      .then((data) => {
        if (!controller.signal.aborted) setResult({ key: requestKey, data, error: null });
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        const error = err instanceof ApiError ? err : new ApiError(0, 'UNKNOWN_ERROR', 'Something went wrong.');
        setResult((r) => ({ key: requestKey, data: r.data, error }));
      });
    return () => controller.abort();
  }, [path, version]);

  const reload = useCallback(() => setVersion((v) => v + 1), []);
  const loading = key !== null && result.key !== key;
  return { data: result.data, error: loading ? null : result.error, loading, reload };
}
