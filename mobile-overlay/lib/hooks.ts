import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';

/** Loads data whenever the screen is focused. */
export function useLoad<T>(fn: () => Promise<T>, deps: any[] = []) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const load = useCallback(async () => {
    setError('');
    try { setData(await fn()); } catch (e: any) { setError(e.message || 'Something went wrong'); }
    finally { setLoading(false); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  useFocusEffect(useCallback(() => { load(); }, [load]));
  return { data, setData, error, loading, reload: load };
}
