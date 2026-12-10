import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import * as SecureStore from 'expo-secure-store';
import { request } from '../services/ApiService';

const AuthContext = createContext(null);
const storageKey = 'delight-travel.session';

export function AuthProvider({ children }) {
  const [session, setSession] = useState(null);
  const [starting, setStarting] = useState(true);
  const [restoreError, setRestoreError] = useState(null);

  const restore = useCallback(async () => {
    setStarting(true);
    setRestoreError(null);
    try {
      const token = await SecureStore.getItemAsync(storageKey);
      if (token) {
        const { user } = await request('/auth/me', { token });
        setSession({ token, user });
      }
    } catch (error) {
      if (error.status === 401) {
        await SecureStore.deleteItemAsync(storageKey).catch(() => {});
        setSession(null);
      } else {
        setRestoreError(error.message);
      }
    } finally {
      setStarting(false);
    }
  }, []);

  useEffect(() => { restore(); }, [restore]);

  const authenticate = async (mode, body) => {
    const { token, user } = await request('/auth/' + mode, { method: 'POST', body });
    await SecureStore.setItemAsync(storageKey, token);
    setSession({ token, user });
  };

  const useApi = useCallback((path, options) => request(path, { ...options, token: session?.token }), [session?.token]);

  const updateUser = useCallback(async () => {
    const { user } = await useApi('/auth/me');
    setSession(previous => previous?.token === session?.token ? { ...previous, user } : previous);
  }, [useApi, session?.token]);

  const logout = async () => {
    await SecureStore.deleteItemAsync(storageKey);
    setSession(null);
    setRestoreError(null);
  };

  return (
    <AuthContext.Provider value={{ session, starting, restoreError, restore, authenticate, useApi, updateUser, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

export const useAuth = () => useContext(AuthContext);
