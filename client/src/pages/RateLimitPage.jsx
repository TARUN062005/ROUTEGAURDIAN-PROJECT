import { useEffect, useState } from 'react';
import { Clock } from 'lucide-react';

export default function RateLimitPage({ retryAt }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!retryAt || retryAt < 0) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [retryAt]);

  const seconds = Math.max(0, Math.ceil(((retryAt || now) - now) / 1000));
  const resume = () => {
    if (window.location.pathname === '/too-many-requests') window.location.replace('/dashboard');
    else window.location.reload();
  };

  return (
    <main className="min-h-dvh grid place-items-center bg-slate-950 px-6 text-slate-100">
      <section className="max-w-sm space-y-5 status-panel">
        <Clock size={28} className="text-cyan-300" />
        <h1 className="text-2xl font-semibold">Too many requests</h1>
        <p className="text-slate-300">RouteGuardian temporarily paused requests. {retryAt > 0 ? 'You can retry when the wait ends.' : 'Wait a few minutes before trying again.'}</p>
        <button className="rg-action disabled:opacity-75" disabled={seconds > 0} onClick={resume}>
          {seconds ? 'Retry in ' + seconds + 's' : 'Try again'}
        </button>
      </section>
    </main>
  );
}
