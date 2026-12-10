import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import * as Location from 'expo-location';
import { useAuth } from './AuthContext';
import useResource from '../hooks/useResource';

const TravelContext = createContext(null);

export function TravelProvider({ children }) {
  const { useApi } = useAuth();
  const [coordinates, setCoordinates] = useState(null);
  const [locationBusy, setLocationBusy] = useState(true);
  const [locationError, setLocationError] = useState(null);
  const locationRequest = useRef(0);
  const savedMutation = useRef(false);

  const locate = useCallback(async () => {
    const requestId = ++locationRequest.current;
    setLocationBusy(true);
    setLocationError(null);
    try {
      const permission = await Location.requestForegroundPermissionsAsync();
      if (!permission.granted) {
        throw new Error('Izin lokasi belum diberikan. Kamu bisa mencari nama kota.');
      }
      const cached = await Location.getLastKnownPositionAsync({ maxAge: 300000, requiredAccuracy: 500 });
      const { coords } = cached || await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
      if (requestId === locationRequest.current) {
        setCoordinates({ lat: coords.latitude, lng: coords.longitude });
        return true;
      }
    } catch (error) {
      if (requestId === locationRequest.current) setLocationError(error.message);
    } finally {
      if (requestId === locationRequest.current) setLocationBusy(false);
    }
    return false;
  }, []);

  useEffect(() => {
    locate();
    return () => { locationRequest.current += 1; };
  }, [locate]);

  const chooseCity = (city) => {
    locationRequest.current += 1;
    setCoordinates({ lat: city.lat, lng: city.lng });
    setLocationError(null);
    setLocationBusy(false);
  };

  const loadSaved = useCallback(signal => useApi('/saved', { signal }), [useApi]);
  const saved = useResource(loadSaved);
  const [overrides, setOverrides] = useState({});
  const isSaved = (id, initial = false) => overrides[id] ?? (saved.data
    ? saved.data.saved.some(item => item.place_id === id)
    : initial);
  const toggleSaved = async place => {
    if (savedMutation.current) return;
    savedMutation.current = true;
    try {
      const previous = isSaved(place.id, place.saved);
      await useApi(previous ? '/saved/' + encodeURIComponent(place.id) : '/saved', {
        method: previous ? 'DELETE' : 'POST',
        body: previous ? undefined : { place_id: place.id },
      });
      setOverrides(value => ({ ...value, [place.id]: !previous }));
      saved.refresh();
    } finally {
      savedMutation.current = false;
    }
  };

  const [planRevision, setPlanRevision] = useState(0);
  const refreshPlans = () => setPlanRevision(value => value + 1);

  return <TravelContext.Provider value={{
    coordinates, locationBusy, locationError, locate, chooseCity,
    saved, toggleSaved, isSaved, planRevision, refreshPlans,
  }}>{children}</TravelContext.Provider>;
}

export const useTravel = () => useContext(TravelContext);
