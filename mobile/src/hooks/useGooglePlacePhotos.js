import { useCallback } from 'react';
import { useAuth } from '../context/AuthContext';
import useResource from './useResource';

const emptyPhotos = [];

export default function useGooglePlacePhotos(place, enabled, limit = 3) {
  const { session, useApi } = useAuth();
  const id = enabled && session?.token ? place?.id : null;
  const label = place?.name;
  const load = useCallback(async signal => {
    if (!id) return null;
    try {
      const { photos } = await useApi('/app/places/' + encodeURIComponent(id) + '/google-photos', {
        query: { limit }, signal, timeoutMs: 30000,
      });
      return {
        id,
        photos: (photos || []).map(photo => ({
          source: { uri: photo.url },
          url: photo.sourceUrl,
          label,
          google: true,
          authors: photo.authors,
        })),
      };
    } catch (error) {
      return { id, error: error.status === 404 ? null : 'Foto Google Maps belum bisa dimuat.' };
    }
  }, [id, label, limit, useApi]);
  const resource = useResource(load);
  const current = id && resource.data?.id === id ? resource.data : null;
  return {
    photos: current?.photos || emptyPhotos,
    loading: Boolean(id && (!current || resource.loading)),
    error: current?.error,
    refresh: resource.refresh,
  };
}
