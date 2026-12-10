import { useCallback } from 'react';
import useResource from './useResource';
import { findCommonsPhotos } from '../services/CommonsPhotos';

const emptyPhotos = [];

export default function useCommonsPhotoSearch(place, enabled) {
  const { id, name, lat, lng } = place || {};
  const altName = place?.raw_tags ? place.raw_tags.alt_name ?? null : undefined;
  const canSearch = Boolean(enabled && id && name?.trim() && Number.isFinite(lat) && Number.isFinite(lng));
  const placeKey = canSearch ? JSON.stringify([id, name, lat, lng]) : null;
  const load = useCallback(async () => {
    if (!placeKey) return null;
    try {
      return { placeKey, ...await findCommonsPhotos({ id, name, lat, lng, altName }) };
    } catch (error) {
      return { placeKey, error: error.message };
    }
  }, [placeKey, id, name, lat, lng, altName]);
  const result = useResource(load);
  const data = canSearch && result.data?.placeKey === placeKey ? result.data : null;

  return {
    matches: data?.matches || emptyPhotos,
    nearby: data?.nearby || emptyPhotos,
    loading: canSearch && (!data || result.loading),
    error: data?.error || null,
    refresh: result.refresh,
  };
}
