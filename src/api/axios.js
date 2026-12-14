import axios from 'axios';

const BASE = import.meta.env.VITE_API_URL || 'https://areaconnectapi-production.up.railway.app/api';
const api = axios.create({ baseURL: BASE, withCredentials: true });

// One refresh at a time, shared by every request that failed with an expired
// token. The refresh token is sent in the body as well as the cookie: the API
// is on another site, so browsers that block third-party cookies never send it.
let refreshing = null;
export function refreshAccessToken() {
  if (!refreshing) {
    refreshing = axios.post(`${BASE}/auth/refresh`, { refreshToken: localStorage.getItem('refreshToken') || undefined }, { withCredentials: true, timeout: 20_000 })
      .then(({ data }) => {
        localStorage.setItem('accessToken', data.data.accessToken);
        return data.data.accessToken;
      })
      .finally(() => { setTimeout(() => { refreshing = null; }, 0); });
  }
  return refreshing;
}
const signOutLocally = () => { localStorage.removeItem('accessToken'); localStorage.removeItem('refreshToken'); };

// Attach access token from localStorage to every request
api.interceptors.request.use((config) => {
  const token = localStorage.getItem('accessToken');
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

// Auto-refresh on 401
api.interceptors.response.use(
  (res) => res,
  async (err) => {
    const original = err.config;
    // Signed in on another device: one device at a time, so this one is out.
    if (err.response?.data?.code === 'SIGNED_IN_ELSEWHERE') {
      signOutLocally();
      const msg = err.response.data.message || 'You signed in on another device, so you were signed out here.';
      try { sessionStorage.setItem('authNotice', msg); } catch {}
      import('react-hot-toast').then(({ default: toast }) => toast(msg, { icon: '🔒', duration: 8000 })).catch(() => {});
      window.dispatchEvent(new CustomEvent('auth:expired'));
      return Promise.reject(err);
    }
    // A site module (payments, marketplace, …) is switched off for this site:
    // let SiteContext refetch the config and tell the user once.
    if (err.response?.status === 403 && err.response?.data?.code === 'MODULE_OFF') {
      window.dispatchEvent(new CustomEvent('site:module-off', { detail: { module: err.response.data.module } }));
    }
    // Only a real "no" (401/403) from the refresh ends the session: a network
    // blip or the API restarting during a deploy just fails this request.
    if (err.response?.status === 401 && original && !original._retry && !/\/auth\/(login|register|refresh|logout)/.test(original.url || '')) {
      original._retry = true;
      try {
        const token = await refreshAccessToken();
        original.headers.Authorization = `Bearer ${token}`;
        return api(original);
      } catch (refreshErr) {
        if ([401, 403].includes(refreshErr?.response?.status)) {
          signOutLocally();
          window.dispatchEvent(new CustomEvent('auth:expired'));
        }
      }
    }
    return Promise.reject(err);
  }
);

export default api;
