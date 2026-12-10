import { useEffect, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { cachedPlacePhoto, loadPlacePhoto } from '../services/PlacePhotos';

// Foto fallback dari backend untuk satu destinasi. Dimuat lazy saat kartu tampil.
export default function usePlacePhoto(place, enabled = true) {
  const { session } = useAuth();
  const id = place?.id;
  const active = Boolean(enabled && id);
  const [state, setState] = useState(() => {
    const value = active ? cachedPlacePhoto(place) : null;
    return { id, value, loading: active && !value };
  });

  useEffect(() => {
    if (!active) return undefined;
    const cached = cachedPlacePhoto(place);
    if (cached) {
      setState({ id, value: cached, loading: false });
      return undefined;
    }
    const controller = new AbortController();
    setState({ id, value: null, loading: true });
    loadPlacePhoto(place, { token: session?.token })
      .then(value => { if (!controller.signal.aborted) setState({ id, value, loading: false }); })
      .catch(() => { if (!controller.signal.aborted) setState({ id, value: null, loading: false }); });
    return () => controller.abort();
    // place berubah identitas tiap render; cukup bergantung pada id dan koordinat
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, id, place?.lat, place?.lng, session?.token]);

  const current = state.id === id ? state : { value: null, loading: active };
  return {
    photo: current.value?.photo || null,
    preview: current.value?.preview || null,
    placeholder: current.value?.placeholder || null,
    loading: active && current.loading,
    done: active && !current.loading,
  };
}
