import { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { flushSync } from 'react-dom';
import { authAPI } from '../api';

const AuthContext = createContext(null);

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(null);
  const [estate, setEstate] = useState(null);
  const [loading, setLoading] = useState(true);

  // Only a real "no" (401/403) signs you out. If the API is restarting or
  // the network blips, try again a few times instead of dropping the session.
  const fetchMe = useCallback(async (attempt = 0) => {
    const n = typeof attempt === 'number' ? attempt : 0;
    try {
      const { data } = await authAPI.getMe();
      const u = data.data;
      setUser(u);
      if (u?.estateId && typeof u.estateId === 'object') {
        setEstate(u.estateId);
      }
      setLoading(false);
    } catch (err) {
      const status = err?.response?.status;
      if (status !== 401 && status !== 403 && n < 4) { setTimeout(() => fetchMe(n + 1), 1500 * (n + 1)); return; }
      setUser(null);
      if (status === 401 || status === 403) { localStorage.removeItem('accessToken'); localStorage.removeItem('refreshToken'); }
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const token = localStorage.getItem('accessToken') || localStorage.getItem('refreshToken');
    if (token) {
      fetchMe();
    } else {
      setLoading(false);
    }
  }, [fetchMe]);

  useEffect(() => {
    const handleExpiry = () => {
      setUser(null);
      setEstate(null);
    };
    window.addEventListener('auth:expired', handleExpiry);
    return () => window.removeEventListener('auth:expired', handleExpiry);
  }, []);

  const login = async (email, password) => {
    const { data } = await authAPI.login({ email, password });
    const { user: u, accessToken, refreshToken, estate: e } = data.data;
    localStorage.setItem('accessToken', accessToken);
    if (refreshToken) localStorage.setItem('refreshToken', refreshToken);
    flushSync(() => {
      setUser(u);
      setEstate(e);
    });
    return u;
  };

  const logout = async () => {
    await import('../utils/push').then((m) => m.disablePush()).catch(() => {});
    await authAPI.logout(localStorage.getItem('refreshToken')).catch(() => {});
    localStorage.removeItem('accessToken');
    localStorage.removeItem('refreshToken');
    setUser(null);
    setEstate(null);
  };

  const register = async (formData) => {
    const { data } = await authAPI.register(formData);
    const { user: u, accessToken, refreshToken, estate: e } = data.data;
    localStorage.setItem('accessToken', accessToken);
    if (refreshToken) localStorage.setItem('refreshToken', refreshToken);
    flushSync(() => {
      setUser(u);
      if (e) setEstate(e);
    });
    // The new estate (with its code) for the sign-up "You're in" step
    return { ...u, estate: e };
  };

  const switchEstate = async (estateId) => {
    const { data } = await authAPI.switchEstate(estateId);
    const { accessToken, estate: e } = data.data;
    localStorage.setItem('accessToken', accessToken);
    flushSync(() => {
      setEstate(e);
      setUser(prev => prev ? { ...prev, estateId: e } : prev);
    });
  };

  return (
    <AuthContext.Provider value={{ user, estate, loading, login, logout, register, fetchMe, switchEstate }}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be inside AuthProvider');
  return ctx;
};
