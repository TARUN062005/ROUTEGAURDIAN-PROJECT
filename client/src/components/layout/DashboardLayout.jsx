import React, { useState, useEffect, useRef } from "react";
import { Outlet, Link, useLocation } from "react-router-dom";
import { useAuth } from "../../lib/auth/hooks/useAuth";
import axios from "axios";

import {
  LayoutDashboard, Map, AlertTriangle, Package,
  Settings, LogOut, Bell, User, Loader2,
  Mail, Megaphone, Anchor, ChevronDown, Navigation,
  ChevronLeft, ChevronRight, Shield, Menu, X
} from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";

const SIDEBAR_W  = 216;
const COLLAPSED_W = 64;
const NAV_H = 64;

const NAV_ITEMS = [
  { to: "/dashboard",  icon: LayoutDashboard, label: "Route map",  exact: true  },
  { to: "/notifications", icon: AlertTriangle, label: "Risk alerts", exact: true },
  { to: "/shipments",  icon: Package,          label: "Shipments",  exact: true  },
];

const DashboardLayout = () => {
  const [statusHost, setStatusHost] = useState(null);
  const { user, logout } = useAuth();
  const location  = useLocation();


  const [collapsed, setCollapsed]                   = useState(true);
  const [openPath, setOpenPath] = useState(null);
  const isProfileOpen = openPath === location.pathname;
  const [failedImage, setFailedImage] = useState(null);
  const avatarError = failedImage === user?.profileImage;

  const profileRef = useRef(null);

  const sidebarW = collapsed ? COLLAPSED_W : SIDEBAR_W;

  // ── Responsive shell: the fixed desktop sidebar becomes an overlay
  //    drawer below the lg breakpoint so mobile viewports keep full width.
  const [isMobile, setIsMobile] = useState(
    () => typeof window !== "undefined" && window.matchMedia("(max-width: 1023px)").matches
  );
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const hamburgerRef = useRef(null);
  const drawerCloseRef = useRef(null);

  useEffect(() => {
    const mq = window.matchMedia("(max-width: 1023px)");
    const onChange = (e) => {
      setIsMobile(e.matches);
      if (!e.matches) setMobileNavOpen(false);
    };
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  // The drawer is closed by explicit handlers on every navigation path out of
  // it (nav links, Settings link, logo button, backdrop, Escape) — no effect
  // needed, which keeps React state updates event-driven.

  // Escape closes the drawer, moves focus into it on open, and restores
  // focus to the trigger button on close.
  useEffect(() => {
    if (!mobileNavOpen) return;
    const onKey = (e) => {
      if (e.key === "Escape") {
        setMobileNavOpen(false);
        hamburgerRef.current?.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    drawerCloseRef.current?.focus();
    return () => document.removeEventListener("keydown", onKey);
  }, [mobileNavOpen]);

  // Click outside profile dropdown
  useEffect(() => {
    const handler = (e) => {
      if (profileRef.current && !profileRef.current.contains(e.target)) setOpenPath(null);
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, []);



  // Warmup is managed entirely server-side during session init / logins to prevent 403s & cold-starts

  // Active User Heartbeat Tracking using visibility and focus
  useEffect(() => {
    if (!user) return;

    let lastPing = 0;
    let intervalId = null;

    const sendHeartbeat = async () => {
      const now = Date.now();
      // Rate-limit pings to at most once per 90 seconds
      if (now - lastPing < 90000) return;
      
      try {
        await axios.post("/api/user/active-ping", {}, { withCredentials: true });
        lastPing = now;
        console.log("[Heartbeat] Active ping sent to server");
      } catch (err) {
        console.warn("[Heartbeat] Active ping failed:", err.message);
      }
    };

    const handleActivity = () => {
      if (document.visibilityState === "visible" && document.hasFocus()) {
        sendHeartbeat();
        // Start or ensure interval is running
        if (!intervalId) {
          intervalId = setInterval(sendHeartbeat, 2 * 60 * 1000); // 2 minutes
        }
      } else {
        // Tab is hidden or blurred, clear interval
        if (intervalId) {
          clearInterval(intervalId);
          intervalId = null;
        }
      }
    };

    // Initial check and setup listeners
    handleActivity();
    window.addEventListener("visibilitychange", handleActivity);
    window.addEventListener("focus", handleActivity);
    window.addEventListener("blur", handleActivity);

    // Clean up
    return () => {
      window.removeEventListener("visibilitychange", handleActivity);
      window.removeEventListener("focus", handleActivity);
      window.removeEventListener("blur", handleActivity);
      if (intervalId) {
        clearInterval(intervalId);
      }
    };
  }, [user]);

  const handleLogout = () => { logout(); };

  // Pages where main content is full-height (no scroll, map fills space)
  const isFullHeight = location.pathname === "/dashboard";

  const pageTitle =
    location.pathname === "/dashboard"   ? "Route map" :
    location.pathname === "/shipments"   ? "Shipments"       :
    location.pathname === "/notifications" ? "Risk alerts"   :
    location.pathname === "/settings"    ? "Settings"        :
    location.pathname === "/profile"     ? "Profile"         :
    location.pathname.replace("/", "").replaceAll("-", " ");

  const isDashboard = location.pathname === "/dashboard";

  return (
    <div data-view={location.pathname.slice(1)} className="dashboard-shell flex h-screen overflow-hidden text-white">

      {/* ══ SIDEBAR ══ */}
      {/* Backdrop for the mobile navigation drawer */}
      {isMobile && mobileNavOpen && (
        <div
          className="fixed inset-0 z-[2990] bg-black/60 backdrop-blur-sm"
          onClick={() => { setMobileNavOpen(false); hamburgerRef.current?.focus(); }}
          aria-hidden="true"
        />
      )}

      <aside
        className={`fixed left-0 top-0 h-screen flex flex-col z-[3000] flex-shrink-0 dashboard-surface-strong rg-sidebar ${isMobile ? `transition-transform duration-200 ease-out ${mobileNavOpen ? "translate-x-0" : "-translate-x-full"}` : ""}`}
        style={{
          width: isMobile ? SIDEBAR_W : sidebarW,
          transition: isMobile ? undefined : "width 0.22s cubic-bezier(0.4,0,0.2,1)",
          overflow: "hidden",
        }}
        inert={isMobile && !mobileNavOpen ? true : undefined}
        aria-label="Main navigation"
      >
        {/* Logo — exactly NAV_H tall, clickable to collapse */}
        <button
          onClick={() => (isMobile ? setMobileNavOpen(false) : setCollapsed(v => !v))}
          className="flex items-center flex-shrink-0 w-full text-left transition-all hover:bg-white/5"
          style={{
            height: NAV_H,
            minHeight: NAV_H,
            padding: collapsed ? "0 14px" : (isMobile ? "0 52px 0 20px" : "0 20px"),
            borderBottom: "1px solid rgba(148,163,184,0.12)",
            gap: 12,
          }}
          title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
        >
          <div
            className="flex items-center justify-center flex-shrink-0 rounded-xl"
            style={{
              width: 36, height: 36,
              background: "var(--accent)",
            }}
          >
            <Anchor size={17} style={{ color: "#041019" }} />
          </div>

          {!collapsed && (
            <div className="flex-1 min-w-0">
              <p className="text-sm font-black leading-none whitespace-nowrap text-white">
                Route<span style={{ color: "var(--accent)" }}>Guardian</span>
              </p>
              <p className="text-[9px] uppercase tracking-[0.28em] font-bold mt-0.5 whitespace-nowrap" style={{ color: "var(--text-secondary)" }}>
                Logistics intelligence
              </p>
            </div>
          )}

          {/* Collapse indicator (desktop only — mobile uses the X close button) */}
          {!collapsed && !isMobile && (
            <ChevronLeft size={14} style={{ color: "#4B5563", flexShrink: 0 }} />
          )}
        </button>

        {/* Mobile drawer close button */}
        {isMobile && (
          <button
            ref={drawerCloseRef}
            onClick={() => { setMobileNavOpen(false); hamburgerRef.current?.focus(); }}
            aria-label="Close navigation menu"
            className="absolute p-2 rounded-lg text-slate-400 hover:text-white hover:bg-white/5 transition-colors"
            style={{ top: 18, right: 12, zIndex: 2 }}
          >
            <X size={18} />
          </button>
        )}

        {/* Navigation */}
        <nav className="flex-1 overflow-y-auto py-4" style={{ padding: collapsed ? "16px 8px" : "16px 12px" }}>
          {!collapsed && (
            <p className="text-[9px] font-black uppercase tracking-[0.28em] px-3 mb-3 text-slate-400">
              Navigation
            </p>
          )}
          <div className="space-y-0.5">
            {NAV_ITEMS.map(({ to, icon: Icon, label }) => {
              const isActive =
                label === "Dashboard"  && location.pathname === "/dashboard"    ? true :
                label === "Risk alerts"&& location.pathname === "/notifications" ? true :
                label === "Shipments"  && location.pathname === "/shipments"    ? true :
                false;

              return (
                <Link
                  key={label}
                  to={to}
                  title={collapsed ? label : ""}
                  onClick={() => isMobile && setMobileNavOpen(false)}
                  className={`relative flex items-center justify-between w-full rounded-2xl transition-all group dashboard-nav-item ${isActive ? 'active' : ''}`}
                  style={{
                    padding: collapsed ? "10px 10px" : "10px 12px",
                    justifyContent: collapsed ? "center" : "space-between",
                  }}
                >
                  <div className="flex items-center" style={{ gap: collapsed ? 0 : 12 }}>
                    <Icon size={17} style={{ flexShrink: 0 }} />
                    {!collapsed && <span className="text-sm font-semibold whitespace-nowrap">{label}</span>}
                  </div>
                  {!collapsed && isActive && (
                    <div className="w-1.5 h-1.5 rounded-full flex-shrink-0" style={{ background: "var(--accent)" }} />
                  )}
                </Link>
              );
            })}
          </div>
        </nav>

        {/* Bottom: Settings + Sign Out */}
        <div style={{ padding: collapsed ? "8px" : "12px", borderTop: "1px solid rgba(148,163,184,0.12)" }} className="space-y-0.5">
          <Link
            to="/settings"
            title={collapsed ? "Settings" : ""}
            onClick={() => isMobile && setMobileNavOpen(false)}
            style={{
              padding: collapsed ? "10px 10px" : "10px 12px",
              justifyContent: collapsed ? "center" : "flex-start",
              gap: collapsed ? 0 : 12,
            }}
            className={`flex items-center w-full rounded-2xl transition-all text-sm font-semibold dashboard-nav-item ${location.pathname === "/settings" ? 'active' : ''}`}
          >
            <Settings size={17} style={{ flexShrink: 0 }} />
            {!collapsed && <span>Settings</span>}
          </Link>

          <button
            onClick={handleLogout}
            title={collapsed ? "Sign Out" : ""}
            className="flex items-center w-full rounded-2xl transition-all text-sm font-semibold rg-btn-danger"
            style={{
              padding: collapsed ? "10px 10px" : "10px 12px",
              justifyContent: collapsed ? "center" : "flex-start",
              gap: collapsed ? 0 : 12,
            }}
          >
            <LogOut size={17} style={{ flexShrink: 0 }} />
            {!collapsed && <span>Sign Out</span>}
          </button>
        </div>
      </aside>
      {isMobile && <nav className="bottom-bar" aria-label="Workspace">
        {NAV_ITEMS.map(({icon:Icon,to,label})=><Link key={to} to={to} aria-current={location.pathname===to?'page':undefined}><Icon size={19}/>{label}</Link>)}
      </nav>}

      {/* ══ CONTENT WRAPPER ══ */}
      <div
        className="flex flex-col h-dvh flex-1 min-w-0"
        style={{
          marginLeft: 0,
          transition: "margin-left 0.22s cubic-bezier(0.4,0,0.2,1)",
        }}
      >
        {/* ── NAVBAR ── */}
        <header
          className="desk-header flex items-center justify-between px-4 sm:px-6 flex-shrink-0 z-[2900] dashboard-surface-strong"
          style={{
            height: NAV_H,
            minHeight: NAV_H,
            borderBottom: "1px solid rgba(148,163,184,0.12)",
          }}
        >
          {/* Left: mobile menu trigger + breadcrumb */}
          <div className="flex items-center gap-2 sm:gap-3 min-w-0">
            {isMobile && (
              <button
                ref={hamburgerRef}
                onClick={() => setMobileNavOpen(true)}
                aria-label="Open navigation menu"
                aria-expanded={mobileNavOpen}
                className="p-2 -ml-1 rounded-lg text-slate-300 hover:text-white hover:bg-white/5 transition-colors flex-shrink-0"
              >
                <Menu size={20} />
              </button>
            )}
            <div className="hidden">
              <img src="/LOGO.png" alt="RouteGuardian Logo" className="w-full h-full object-cover" />
            </div>
            <div className="min-w-0">
              <p className="hidden text-[10px] font-bold uppercase tracking-[0.12em] text-[#00C2FF] leading-none mb-1 truncate">
                RouteGuardian
              </p>
              <p className="text-sm font-bold capitalize leading-none text-white truncate">
                {pageTitle}
              </p>
            </div>
          </div>

          {!isMobile && <nav className="top-routes" aria-label="Workspace">
            <Link to="/dashboard" className="wordmark" onClick={event=>{if(isDashboard)event.preventDefault();}}><Shield size={22}/>RouteGuardian</Link>
            {NAV_ITEMS.map(({icon:Icon,to,label})=><Link key={to} to={to}
              aria-current={location.pathname===to?'page':undefined}><Icon size={16}/>{label}</Link>)}
          </nav>}
          <div ref={setStatusHost} className="status-host"/>
          {/* Right: actions */}
          <div className="flex items-center gap-2 flex-shrink-0">
            {isDashboard && (
              <button
                aria-label="New Route" onClick={() => window.dispatchEvent(new CustomEvent("toggleNewRoute"))}
                className="rg-btn-primary flex items-center gap-1.5 sm:gap-2 px-3 sm:px-4 py-2 text-sm flex-shrink-0 whitespace-nowrap"
              >
                <Navigation size={14} /> New<span className="min-[360px]:inline hidden">Route</span>
              </button>
            )}

            {/* Profile */}
            <div className="relative animate-fade-in" ref={profileRef}>
              <button
                onClick={() => setOpenPath(isProfileOpen ? null : location.pathname)}
                className="flex items-center gap-2.5 pl-2 pr-3.5 py-1.5 rounded-2xl border border-slate-800/80 bg-slate-950/45 hover:bg-[#101826]/70 hover:border-slate-700/60 shadow-md transition-all cursor-pointer active:scale-95 group relative"
              >
                <div className="w-8 h-8 rounded-full flex items-center justify-center text-xs font-black overflow-hidden shadow-inner border border-slate-800 bg-cyan-500 text-slate-950 group-hover:border-cyan-400 transition-colors relative">
                  {user?.profileImage && !avatarError ? (
                    <img 
                      src={user.profileImage} 
                      alt="profile" 
                      className="w-full h-full object-cover" 
                      onError={() => setFailedImage(user.profileImage)}
                    />
                  ) : (
                    user?.name?.charAt(0)?.toUpperCase() || "U"
                  )}
                  {/* Active telemetry indicator dot */}
                  <span className="absolute bottom-0 right-0 block h-2 w-2 rounded-full bg-emerald-500 ring-1 ring-slate-950 shadow-[0_0_8px_#10b981] animate-pulse" />
                </div>
                <span className="text-xs font-bold hidden sm:block text-slate-300 group-hover:text-white transition-colors">
                  {user?.name?.split(" ")[0] || "User"}
                </span>
                <ChevronDown 
                  size={12} 
                  className="text-slate-500 group-hover:text-slate-300 transition-transform duration-300"
                  style={{ transform: isProfileOpen ? "rotate(180deg)" : "rotate(0deg)" }}
                />
              </button>

              <AnimatePresence>
                {isProfileOpen && (
                  <motion.div
                    initial={{ opacity: 0, y: 12, scale: 0.95 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: 8, scale: 0.95 }}
                    transition={{ duration: 0.18, ease: "easeOut" }}
                    className="absolute right-0 mt-3 w-64 rounded-[24px] shadow-[0_20px_50px_rgba(0,0,0,0.6)] py-4 z-[3100] backdrop-blur-xl border border-white/10 flex flex-col overflow-hidden bg-slate-950/90"
                  >
                    {/* Centered Profile Details and Clearance Badge */}
                    <div className="px-5 pb-4.5 flex flex-col items-center text-center border-b border-white/5">
                      <div className="w-16 h-16 rounded-full overflow-hidden border-2 border-cyan-500/25 shadow-[0_0_15px_rgba(0,194,255,0.15)] bg-slate-950 flex items-center justify-center mb-3">
                        {user?.profileImage && !avatarError ? (
                          <img 
                            src={user.profileImage} 
                            alt="profile" 
                            className="w-full h-full object-cover" 
                            onError={() => setFailedImage(user.profileImage)}
                          />
                        ) : (
                          <span className="text-xl font-black text-cyan-400">
                            {user?.name?.charAt(0)?.toUpperCase() || "U"}
                          </span>
                        )}
                      </div>
                      <p className="text-sm font-black text-slate-100 truncate max-w-full leading-tight">{user?.name || "Operative"}</p>
                      <p className="text-[10px] text-slate-500 font-semibold truncate max-w-full mt-0.5 mb-3.5">{user?.email}</p>
                      
                      <div className="inline-flex items-center gap-1.5 px-3.5 py-1 rounded-full bg-cyan-500/10 border border-cyan-500/20 text-cyan-400 text-[9px] font-black uppercase tracking-[0.15em] select-none shadow-sm">
                        <Shield size={9} className="text-cyan-400" /> {user?.role || 'operator'} Clearance
                      </div>
                    </div>

                    <div className="py-1.5">
                      {[
                        { to: "/profile",  icon: User,     label: "My Profile" },
                        { to: "/settings", icon: Settings, label: "Settings"   },
                      ].map(({ to, icon: Icon, label }) => (
                        <Link key={to} to={to} onClick={() => setOpenPath(null)}
                          className="flex items-center gap-3 px-5 py-3 text-xs font-bold uppercase tracking-wider text-slate-400 transition-all hover:text-[#00C2FF] hover:bg-white/5 group/item"
                        >
                          <Icon size={14} className="text-slate-500 group-hover/item:text-[#00C2FF] group-hover/item:translate-x-0.5 transition-all" /> 
                          <span className="group-hover/item:translate-x-0.5 transition-transform">{label}</span>
                        </Link>
                      ))}
                    </div>

                    <div className="border-t border-white/5 mx-4 my-1" />

                    <div className="py-1">
                      <button onClick={handleLogout}
                        className="flex items-center gap-3 w-full px-5 py-3 text-xs font-bold uppercase tracking-wider text-red-400 hover:text-red-300 hover:bg-red-950/20 transition-all text-left cursor-pointer group/logout"
                      >
                        <LogOut size={14} className="text-red-400 group-hover/logout:-translate-x-0.5 transition-transform" /> 
                        <span>Sign Out</span>
                      </button>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </div>
        </header>

        {/* ── MAIN CONTENT ── */}
        <main
          className={`flex-1 min-w-0 ${isFullHeight ? "overflow-hidden" : "overflow-y-auto"}`}
          style={{ background: "#0B1220" }}
        >
          <Outlet context={statusHost} />
        </main>
      </div>
    </div>
  );
};

export default DashboardLayout;
