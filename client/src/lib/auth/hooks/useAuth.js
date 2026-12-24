import { createContext, useContext } from 'react';
import axios from 'axios';
import API_BASE from '../../apiBase';

export const AuthContext = createContext(null);

// Configure global Axios settings for RouteGuardian.
// In dev, API_BASE is paired with the page's own hostname so cookies, CSRF
// and CORS origins always match (see lib/apiBase.js).
axios.defaults.baseURL = API_BASE;
axios.defaults.withCredentials = true;

let csrfTokenMemory = null;

export const fetchCsrfToken = async () => {
  try {
    const backendUrl = API_BASE;
    const res = await axios.get(`${backendUrl}/api/auth/csrf-token`, { withCredentials: true });
    if (res.data?.csrfToken) {
      csrfTokenMemory = res.data.csrfToken;
    }
  } catch (err) {
    if (err.response?.status === 429) throw err;
    console.warn('[AUTH] Failed to fetch CSRF token from bootstrap endpoint:', err.message);
  }
};
// Request interceptor to attach X-XSRF-TOKEN header on mutating requests
axios.interceptors.request.use(
  (config) => {
    const backend = new URL(API_BASE || '/', window.location.origin);
    const destination = new URL(config.url, new URL(config.baseURL || '/', window.location.origin));
    if (destination.origin !== backend.origin && destination.origin !== window.location.origin) {
      config.withCredentials = false;
      return config;
    }
    config.withCredentials = true;
    const getCookie = (name) => {
      const value = `; ${document.cookie}`;
      const parts = value.split(`; ${name}=`);
      if (parts.length === 2) return parts.pop().split(';').shift();
      return null;
    };
    const xsrfToken = getCookie('XSRF-TOKEN') || csrfTokenMemory;
    if (xsrfToken && ['post', 'put', 'delete', 'patch'].includes(config.method?.toLowerCase())) {
      config.headers['X-XSRF-TOKEN'] = xsrfToken;
      config.headers['X-CSRF-Token'] = xsrfToken;
    }
    return config;
  },
  (error) => Promise.reject(error)
);

export const API = axios;

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used within AuthProvider');
  return context;
};

export const clearCsrf = () => { csrfTokenMemory = null; };
