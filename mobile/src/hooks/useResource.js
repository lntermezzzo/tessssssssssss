import { useCallback, useEffect, useState } from 'react';

export default function useResource(load) {
  const [state, setState] = useState({ data: null, error: null, loading: true });
  const [revision, setRevision] = useState(0);
  const refresh = useCallback(() => setRevision(value => value + 1), []);

  useEffect(() => {
    const controller = new AbortController();
    setState(previous => ({ ...previous, error: null, loading: true }));
    Promise.resolve()
      .then(() => load(controller.signal))
      .then(data => {
        if (!controller.signal.aborted) setState({ data, error: null, loading: false });
      })
      .catch(error => {
        if (!controller.signal.aborted) {
          setState(previous => ({ ...previous, error: error.message, loading: false }));
        }
      });
    return () => controller.abort();
  }, [load, revision]);

  return { ...state, refresh };
}
