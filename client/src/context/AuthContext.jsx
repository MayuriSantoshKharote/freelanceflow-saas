import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { apiRequest } from '../lib/api';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState(null);
  const [dataVersion, setDataVersion] = useState(0);

  const showToast = useCallback((type, message) => {
    setToast({ id: Date.now(), type, message });
  }, []);

  const clearToast = useCallback(() => {
    setToast(null);
  }, []);

  useEffect(() => {
    if (!toast) return undefined;
    const timer = setTimeout(() => setToast(null), 5000);
    return () => clearTimeout(timer);
  }, [toast]);

  const bumpDataVersion = useCallback(() => {
    setDataVersion((v) => v + 1);
  }, []);

  const refreshUser = useCallback(async () => {
    try {
      const data = await apiRequest('/api/auth/me');
      setUser(data.user);
      return data.user;
    } catch {
      setUser(null);
      return null;
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refreshUser();
  }, [refreshUser]);

  const login = useCallback(async (email, password) => {
    const data = await apiRequest('/api/auth/login', {
      method: 'POST',
      body: { email, password },
    });
    setUser(data.user);
    return data.user;
  }, []);

  const register = useCallback(async (name, email, password) => {
    const data = await apiRequest('/api/auth/register', {
      method: 'POST',
      body: { name, email, password },
    });
    setUser(data.user);
    return data.user;
  }, []);

  const logout = useCallback(async () => {
    await apiRequest('/api/auth/logout', { method: 'POST' });
    setUser(null);
  }, []);

  const toggleDemoPlan = useCallback(
    async (plan) => {
      const data = await apiRequest('/api/auth/upgrade-demo', {
        method: 'POST',
        body: plan ? { plan } : {},
      });
      setUser(data.user);
      bumpDataVersion();
      showToast('success', `Switched account plan to ${data.user.plan}`);
      return data.user;
    },
    [bumpDataVersion, showToast]
  );

  const loadSampleData = useCallback(async () => {
    const data = await apiRequest('/api/demo/load-sample', { method: 'POST' });
    bumpDataVersion();
    showToast(
      'success',
      `Sample data loaded: ${data.loaded.clients} clients, ${data.loaded.projects} projects, ${data.loaded.tasks} task, ${data.loaded.timeLogs} unbilled time log.`
    );
    return data;
  }, [bumpDataVersion, showToast]);

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        toast,
        showToast,
        clearToast,
        dataVersion,
        bumpDataVersion,
        refreshUser,
        login,
        register,
        logout,
        toggleDemoPlan,
        loadSampleData,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
