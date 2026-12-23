import { createContext, useContext } from 'react';
import axios from 'axios';

export const AuthContext = createContext(null);

// Configure global Axios settings for RouteGuardian
axios.defaults.baseURL = import.meta.env.VITE_BACKEND_URL || '';
axios.defaults.withCredentials = true;

let csrfTokenMemory = null;

export const fetchCsrfToken = async () => {
  try {
    const backendUrl = import.meta.env.VITE_BACKEND_URL || '';
    const res = await axios.get(`${backendUrl}/api/auth/csrf-token`, { withCredentials: true });
    if (res.data?.csrfToken) {
      csrfTokenMemory = res.data.csrfToken;
    }
  } catch (err) {
    console.warn('[AUTH] Failed to fetch CSRF token from bootstrap endpoint:', err.message);
  }
};
// Request interceptor to attach X-XSRF-TOKEN header on mutating requests
axios.interceptors.request.use(
  (config) => {
    const backend = new URL(import.meta.env.VITE_BACKEND_URL || '/', window.location.origin);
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
