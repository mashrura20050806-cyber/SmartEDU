import { createContext, useCallback, useEffect, useMemo, useState } from 'react';
import ApiClient from '../api/ApiClient.js';
import AuthApi from '../api/auth.api.js';

export const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [permissions, setPermissions] = useState({});
  const [status, setStatus] = useState('loading');

  const refresh = useCallback(async () => {
    setStatus('loading');
    try {
      const data = await ApiClient.get('/auth/me');
      const access = await ApiClient.get('/permissions/me');
      setUser(data.user);
      setPermissions(access.permissions);
      setStatus('authenticated');
    } catch (error) {
      if (error.status === 401) {
        setUser(null);
        setPermissions({});
        setStatus('anonymous');
      } else {
        setStatus('error');
      }
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  // The server says the session is over: sign out in the UI instead of leaving a page that only shows errors.
  useEffect(() => {
    const onEnded = () => {
      setUser(null);
      setPermissions({});
      setStatus('anonymous');
    };
    window.addEventListener('smartedu:session-ended', onEnded);
    return () => window.removeEventListener('smartedu:session-ended', onEnded);
  }, []);

  // Pick up permission changes an administrator made while this tab was open.
  useEffect(() => {
    if (status !== 'authenticated') return undefined;
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return;
      ApiClient.get('/permissions/me').then((access) => setPermissions(access.permissions)).catch(() => {});
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [status]);

  const login = useCallback(async (credentials) => {
    const data = await ApiClient.post('/auth/login', credentials);
    const access = await ApiClient.get('/permissions/me');
    setUser(data.user);
    setPermissions(access.permissions);
    setStatus('authenticated');
    return data.user;
  }, []);

  // One-click sign-in to a demo account (development only; the server refuses it otherwise).
  const quickLogin = useCallback(async (key) => {
    const data = await AuthApi.quickLogin(key);
    const access = await ApiClient.get('/permissions/me');
    setUser(data.user);
    setPermissions(access.permissions);
    setStatus('authenticated');
    return data.user;
  }, []);

  const register = useCallback(async (details) => ApiClient.post('/auth/register', details), []);

  const logout = useCallback(async () => {
    await ApiClient.post('/auth/logout', {});
    setUser(null);
    setPermissions({});
    setStatus('anonymous');
  }, []);

  const value = useMemo(
    () => ({ user, permissions, status, login, quickLogin, register, logout, refresh }),
    [user, permissions, status, login, quickLogin, register, logout, refresh],
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}