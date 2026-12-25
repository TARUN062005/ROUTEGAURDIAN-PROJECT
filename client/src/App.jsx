import { lazy, Suspense, useEffect, useState } from 'react';
import { Routes, Route, Navigate } from 'react-router-dom';
import { Toaster, toast } from 'react-hot-toast';
import axios from 'axios';
import API_BASE from './lib/apiBase';

// Pages
const LandingPage = lazy(() => import('./pages/LandingPage'));
const AuthPage = lazy(() => import('./pages/AuthPage'));
const Dashboard = lazy(() => import('./pages/Dashboard'));
const ShipmentsPage = lazy(() => import('./pages/ShipmentsPage'));
const ProfilePage = lazy(() => import('./pages/ProfilePage'));
const SettingsPage = lazy(() => import('./pages/SettingsPage'));
const RateLimitPage = lazy(() => import('./pages/RateLimitPage'));
const NotFound = lazy(() => import('./pages/NotFound'));
const NotificationsPage = lazy(() => import('./pages/NotificationsPage'));

// Layouts & Guards
import DashboardLayout from './components/layout/DashboardLayout';
import ProtectedRoutes from './components/common/ProtectedRoutes';

function App() {
  const [online,setOnline]=useState(navigator.onLine);
  useEffect(()=>{
    const update=()=>setOnline(navigator.onLine);
    window.addEventListener('online',update);
    window.addEventListener('offline',update);
    return ()=>{window.removeEventListener('online',update);window.removeEventListener('offline',update);};
  },[]);
  useEffect(() => {
    const runWarmup = async () => {
      const warmedUp = sessionStorage.getItem('app_warmed_up');
      if (warmedUp) return;

      let ready = false;
      let toastId = null;
      const timeoutId = setTimeout(() => {
        toastId = toast.loading('Initializing intelligence services...', {
          id: 'warmup-toast',
          duration: Infinity,
        });
      }, 1500);

      try {
        const backendUrl = API_BASE;
        await axios.get(`${backendUrl}/health`, { timeout: 15000 });
        ready = true;
        sessionStorage.setItem('app_warmed_up', 'true');
      } catch (err) {
        console.warn('Warmup request failed:', err.message);
      } finally {
        clearTimeout(timeoutId);
        if (toastId) {
          toast.dismiss(toastId);
          if (ready) toast.success('Server connected.');
            else toast.error('Server unavailable. Try again shortly.');
        }
      }
    };

    runWarmup();
  }, []);

  return (
    <>
      {!online&&<div className="offline-line" role="status">Offline. Reconnect to check current conditions or sync changes.</div>}
      <Toaster
        position="top-right"
        toastOptions={{
          style: {
            borderRadius: '12px',
            background: 'var(--surface)',
            color: 'var(--text-primary)',
            border: '1px solid var(--border)',
            boxShadow: '0 10px 24px rgba(0,0,0,0.35)',
          }
        }}
      />

      <Suspense fallback={<div role="status">Loading…</div>}><Routes>
        {/* Public */}
        <Route path="/" element={<LandingPage />} />
        <Route path="/auth" element={<AuthPage />} />
        <Route path="/too-many-requests" element={<RateLimitPage />} />

        {/* Protected */}
        <Route element={<ProtectedRoutes />}>
          <Route element={<DashboardLayout />}>
            <Route path="/dashboard"   element={<Dashboard />} />
            <Route path="/shipments"   element={<ShipmentsPage />} />
            <Route path="/profile"     element={<ProfilePage />} />
            <Route path="/settings"    element={<SettingsPage />} />
            <Route path="/notifications" element={<NotificationsPage />} />
          </Route>
        </Route>

        <Route path="*" element={<NotFound />} />
      </Routes></Suspense>
    </>
  );
}

export default App;
