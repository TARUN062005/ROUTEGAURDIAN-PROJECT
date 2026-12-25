import {reportLinks} from '../lib/routeReports';
import {useAuth} from '../lib/auth/hooks/useAuth';
import FeedStatus from '../components/FeedStatus';
import React, { useEffect, useMemo, useState } from "react";
import axios from "axios";
import toast from "react-hot-toast";
import { motion, AnimatePresence } from "framer-motion";
import {
  Bell, Loader2, ShieldAlert, AlertTriangle, AlertCircle,
  ExternalLink, RefreshCw, Search, X,
  MapPin
} from "lucide-react";
import {stamp} from '../lib/routeOptions';

function ReportImage({report}){
  const [failed,setFailed]=useState(false);
  return !failed && report.image_url?.startsWith('https://')
    ? <img src={report.image_url} alt="" loading="lazy" referrerPolicy="no-referrer"
        className="w-full h-full object-cover" onError={()=>setFailed(true)}/>
    : <div className="report-placeholder"><ShieldAlert size={28}/>{report.category || 'Global report'}</div>;
}
import API_BASE from "../lib/apiBase";

const BASE_URL = API_BASE;

const SEV_CONFIG = {
  UNKNOWN: { icon: AlertCircle, color: "#A9BDBF", bg: "#21464F", border: "#8A9A9E" },
  CRITICAL: { icon: ShieldAlert,  color: "#FF5C7A", bg: "rgba(255,92,122,0.12)", border: "rgba(255,92,122,0.3)" },
  HIGH:     { icon: AlertTriangle, color: "#FF9F43", bg: "rgba(255,159,67,0.12)", border: "rgba(255,159,67,0.3)" },
  MODERATE: { icon: AlertCircle,   color: "#00C2FF", bg: "rgba(0,194,255,0.12)",  border: "rgba(0,194,255,0.3)"  },
  LOW:      { icon: AlertCircle,   color: "#10B981", bg: "rgba(16,185,129,0.12)",  border: "rgba(16,185,129,0.3)"  },
};

const getDomain = (urlStr) => {
  if (!urlStr) return "";
  try {
    return new URL(urlStr).hostname;
  } catch {
    return "";
  }
};

const getCategoryBadgeStyle = (category) => {
  const cat = (category || '').toLowerCase().trim();
  if (cat.includes('conflict') || cat.includes('protest') || cat.includes('terrorism') || cat.includes('dispute')) {
    return { bg: 'rgba(239, 68, 68, 0.12)', text: '#ef4444', border: 'rgba(239, 68, 68, 0.25)' };
  }
  if (cat.includes('weather') || cat.includes('storm') || cat.includes('disaster')) {
    return { bg: 'rgba(245, 158, 11, 0.12)', text: '#f59e0b', border: 'rgba(245, 158, 11, 0.25)' };
  }
  if (cat.includes('piracy') || cat.includes('maritime') || cat.includes('sea')) {
    return { bg: 'rgba(59, 130, 246, 0.12)', text: '#3b82f6', border: 'rgba(59, 130, 246, 0.25)' };
  }
  if (cat.includes('sanctions') || cat.includes('border') || cat.includes('port') || cat.includes('restriction') || cat.includes('closure')) {
    return { bg: 'rgba(168, 85, 247, 0.12)', text: '#a855f7', border: 'rgba(168, 85, 247, 0.25)' };
  }
  return { bg: 'rgba(16, 185, 129, 0.12)', text: '#10b981', border: 'rgba(16, 185, 129, 0.25)' };
};



const publisher = a => getDomain(a.source_url) || a.source || "";
const NotificationsPage = () => {
  const {user}=useAuth();
  const links=reportLinks(user?.id);
  const [routeOnly,setRouteOnly]=useState(false);
  const [loading, setLoading] = useState(true);
  const [feed,setFeed]=useState(null);
  const [alerts, setAlerts] = useState([]);
  const [openAlert, setOpenAlert] = useState(null);
  const reportDialog = React.useRef(null);
  useEffect(()=>{
    if(!openAlert)return;
    const dialog=reportDialog.current;
    dialog.showModal();
    return ()=>dialog.close();
  },[openAlert]);
  const [modalContent, setModalContent] = useState("");
  const [modalContentLoading, setModalContentLoading] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [source,setSource]=useState("");
  const [page,setPage]=useState(1);
  const [selectedSeverity, setSelectedSeverity] = useState("all");
  const [selectedCategory, setSelectedCategory] = useState("all");
  const [selectedDateRange, setSelectedDateRange] = useState("all");

  const activeSev = openAlert ? (SEV_CONFIG[openAlert.severity?.toUpperCase()] || SEV_CONFIG.UNKNOWN) : null;
  const ThreatIcon = activeSev?.icon;

  const articleRequest=React.useRef(null);
  const handleOpenAlert = async (alert) => {
    articleRequest.current?.abort();
    const request=new AbortController();
    articleRequest.current=request;
    setModalContentLoading(false);
    setOpenAlert(alert);
    setModalContent("");
    if (!alert.source_url) {
      setModalContent(alert.title);
      return;
    }

    try {
      setModalContentLoading(true);
      const res = await axios.get(`${BASE_URL}/api/ai/article-content`, {
        signal: request.signal, params: { url: alert.source_url, title: alert.title }
      });
      if (res.data?.success) {
        setModalContent(res.data.text);
      } else {
        setModalContent(alert.title);
      }
    } catch {
      if (!request.signal.aborted) setModalContent(alert.title);
    } finally {
      if (!request.signal.aborted) setModalContentLoading(false);
    }
  };

  const fetchAlerts = async (isBackground = false) => {
    try {
      if (!isBackground) {
        setLoading(true);
      }
      const res = await axios.get(`${BASE_URL}/api/ai/alerts`, { withCredentials: true });
      if (res.data?.success) {
        const freshAlerts = res.data.alerts || [];
        setAlerts(freshAlerts);
        setFeed(res.data);
        sessionStorage.setItem("global_alerts_cache", JSON.stringify(freshAlerts));
      } else {
        setFeed({status:"unavailable"});
        toast.error("Failed to load live risk feed");
      }
    } catch (err) {
      setFeed(previous=>({status:previous?.status==='cached' || previous?.alerts?.length?'cached':'unavailable'}));
      toast.error(err.response?.data?.message || "Failed to load live risk feed");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const cached = sessionStorage.getItem("global_alerts_cache");
    if (cached) {
      try {
        const parsed = JSON.parse(cached);
        if(!Array.isArray(parsed) || !parsed.length || parsed.some(e=>!e.source_url ||
          !Number.isFinite(Date.parse(e.published)) || Date.now()-Date.parse(e.published)>72*3600000))
          throw Error('Expired cache');
        setFeed({status:'cached'});
        setAlerts(parsed);
        setLoading(false);
        fetchAlerts(true);
        return;
      } catch (e) {
        console.warn("Failed to parse global alerts cache", e);
      }
    }
    fetchAlerts(false);
  }, []);

  // Compute dynamic categories
  const categories = useMemo(() => {
    const cats = new Set();
    alerts.forEach((a) => {
      if (a.category) {
        cats.add(a.category.toLowerCase());
      }
    });
    return Array.from(cats);
  }, [alerts]);

  // Filtered alerts
  const filteredAlerts = useMemo(() => {
    return alerts.filter((a) => {
      // 1. Search Query
      const matchQuery =
        !searchQuery.trim() ||
        a.title?.toLowerCase().includes(searchQuery.toLowerCase()) ||
        a.category?.toLowerCase().includes(searchQuery.toLowerCase()) ||
        a.country?.toLowerCase().includes(searchQuery.toLowerCase()) ||
        a.source?.toLowerCase().includes(searchQuery.toLowerCase());

      // 2. Severity
      const matchSeverity =
        selectedSeverity === "all" ||
        (SEV_CONFIG[a.severity?.toUpperCase()] ? a.severity.toUpperCase() : 'UNKNOWN') === selectedSeverity;

      // 3. Category
      const matchCategory =
        selectedCategory === "all" ||
        a.category?.toLowerCase() === selectedCategory.toLowerCase();

      // 4. Date Range
      const matchDate = (() => {
        if (selectedDateRange === "all") return true;
        if (!(a.published || a.published_at)) return false;
        const pubDate = new Date(a.published || a.published_at);
        const now = new Date();
        const diffMs = now - pubDate;
        if (selectedDateRange === "24h") return diffMs <= 24 * 60 * 60 * 1000;
        if (selectedDateRange === "48h") return diffMs <= 48 * 60 * 60 * 1000;

        return true;
      })();

      return (!routeOnly || links?.has(a.source_url)) && (!source || source===publisher(a)) && matchQuery && matchSeverity && matchCategory && matchDate;
    });
  }, [alerts, links, routeOnly, source, searchQuery, selectedSeverity, selectedCategory, selectedDateRange]);

  const sources=[...new Set(alerts.map(publisher).filter(Boolean))].sort();
  const pages=Math.max(1,Math.ceil(filteredAlerts.length/6));
  const current=Math.min(page,pages);
  const offset=(current-1)*6;
  const reset=()=>{
    setPage(1);setRouteOnly(false);setSource('');setSearchQuery('');setSelectedSeverity('all');
    setSelectedCategory('all');setSelectedDateRange('all');
  };
  return (
    <div className="alert-view">
      <div className="alert-content">
        <div className="alert-heading">
          <div><h1>Risk Alerts</h1>
            {loading ? <p role="status">Checking reports…</p> : <><span>{alerts.length} global reports</span><FeedStatus feed={feed}/></>}
          </div>
          <button disabled={loading} onClick={()=>fetchAlerts()}><RefreshCw size={15}/>Refresh feed</button>
        </div>
        <div className="alert-counts">
          {!loading && ['Critical','High','Moderate','Low','Unknown'].map(label=>{
            const level=label.toUpperCase(), {color,icon:Icon}=SEV_CONFIG[level];
            const count=alerts.filter(a=>(SEV_CONFIG[a.severity?.toUpperCase()]?a.severity.toUpperCase():'UNKNOWN')===level).length;
            return (count>0 || level!=='UNKNOWN') && <button key={level} style={{'--level':color}}
              aria-pressed={selectedSeverity===level} onClick={()=>{setPage(1);setSelectedSeverity(selectedSeverity===level?'all':level)}}>
              <Icon size={13}/>{label}: {count}</button>;
          })}
        </div>
        <div className="alert-tools" onChange={()=>setPage(1)}>
          <label><Search size={16}/><input type="search" aria-label="Search reports" placeholder="Search incidents, countries or ports" value={searchQuery} onChange={e=>setSearchQuery(e.target.value)}/></label>
          <select aria-label="Category" value={selectedCategory} onChange={e=>setSelectedCategory(e.target.value)}>
            <option value="all">All categories</option>{categories.map(c=><option key={c}>{c}</option>)}
          </select>
          <select aria-label="Severity" value={selectedSeverity} onChange={e=>setSelectedSeverity(e.target.value)}>
            <option value="all">All severities</option>{Object.keys(SEV_CONFIG).map(c=><option key={c}>{c}</option>)}
          </select>
          <select aria-label="Source" value={source} onChange={e=>setSource(e.target.value)}>
            <option value="">All sources</option>{sources.map(c=><option key={c}>{c}</option>)}
          </select>
          <div>{['24h','48h','all'].map(t=><button key={t} aria-pressed={t===selectedDateRange}
            onClick={()=>{setPage(1);setSelectedDateRange(t)}}>{t==='all'?'All':t}</button>)}</div>
          <button onClick={reset}>Reset</button>
          {links && <button className="route-only" role="switch" aria-checked={routeOnly} onClick={()=>{setPage(1);setRouteOnly(!routeOnly)}}>Last assessed route</button>}
        </div>
        <div className="incident-grid" aria-busy={loading}>
          {loading ? Array.from({length:6},(_,i)=><div key={i} className="alert-skeleton"/>) :
            filteredAlerts.slice(offset,offset+6).map((n,i)=>{
              const level=SEV_CONFIG[n.severity?.toUpperCase()]?n.severity.toUpperCase():'UNKNOWN';
              const {icon:Icon,color}=SEV_CONFIG[level];
              return <article key={n.id || (n.source_url || n.title)+i} style={{'--level':color}}>
                <div className="incident-top">
                  <div className="incident-photo"><ReportImage key={n.image_url} report={n}/></div>
                  <div>
                    <div className="incident-byline"><span>{publisher(n)||'Source unavailable'}</span><b><Icon size={12}/>{level}</b></div>
                    {links?.has(n.source_url) && <small className="block text-cyan-300">In route assessment</small>}
                    <time>{stamp(n.published || n.published_at,true)}</time>
                    <h2>{n.title}</h2>
                  </div>
                </div>
                {n.summary && <p>{n.summary}</p>}
                <footer><span>{n.category || 'Global'}{n.country && ' · '+n.country}</span>
                {Number.isFinite(n.confidence) && <span>Match {n.confidence.toFixed(2)}</span>}
                <button onClick={()=>handleOpenAlert(n)}>Read report</button></footer>
              </article>
            })}
        </div>
        {!loading && (!filteredAlerts.length ? <div className="alert-empty"><Bell/><h2>{alerts.length?'No matching reports':'No reports available'}</h2>
          {alerts.length?<button onClick={reset}>Clear filters</button>:<p>Missing reports do not confirm safe conditions.</p>}</div> :
          <div className="alert-pages"><span aria-live="polite">Showing {offset+1}–{Math.min(offset+6,filteredAlerts.length)} of {filteredAlerts.length} · Page {current} of {pages}</span>
          <button disabled={current===1} onClick={()=>setPage(current-1)}>Previous</button>
          <button disabled={current===pages} onClick={()=>setPage(current+1)}>Next</button></div>)}
        {/* SECTION 4: Alert Details Modal */}
        <AnimatePresence>
          {openAlert && (
            <dialog ref={reportDialog} onCancel={()=>setOpenAlert(null)} aria-label="Incident report" className="bg-transparent text-white w-full h-full m-auto fixed inset-0 z-[5000] flex items-center justify-center p-4">
              {/* Backdrop */}
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                className="fixed inset-0 bg-black/80 backdrop-blur-sm"
                onClick={() => setOpenAlert(null)}
              />

              {/* Modal Container */}
              <motion.div
                initial={{ opacity: 0, scale: 0.95, y: 16 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.95, y: 16 }}
                transition={{ type: "spring", duration: 0.3 }}
                className="relative w-full max-w-2xl rounded-[24px] bg-[#0E1624] border border-white/5 shadow-2xl overflow-hidden flex flex-col max-h-[90vh] z-10"
              >
                {/* Modal Header */}
                <div className="flex items-start justify-between p-6 bg-[#101826] border-b border-white/5">
                  <div className="flex items-start gap-4">
                    {ThreatIcon && (
                      <div className="w-10 h-10 rounded-xl flex items-center justify-center flex-shrink-0" style={{ background: activeSev.bg, border: `1px solid ${activeSev.border}` }}>
                        <ThreatIcon size={18} style={{ color: activeSev.color }} />
                      </div>
                    )}
                    <div>
                      <div className="flex items-center gap-2 mb-1.5 flex-wrap">
                        {(() => {
                          const catStyle = getCategoryBadgeStyle(openAlert.category);
                          return (
                            <span
                              className="text-[9px] font-black uppercase px-2 py-0.5 rounded border"
                              style={{ backgroundColor: catStyle.bg, color: catStyle.text, borderColor: catStyle.border }}
                            >
                              {openAlert.category || "General"}
                            </span>
                          );
                        })()}
                        {activeSev && (
                          <span className="text-[9px] font-black uppercase px-2 py-0.5 rounded border"
                            style={{
                              background: activeSev.bg,
                              color: activeSev.color,
                              borderColor: activeSev.border
                            }}
                          >
                            {openAlert.severity}
                          </span>
                        )}
                      </div>
                      <h3 className="text-base font-black leading-snug text-white pr-4">
                        {openAlert.title}
                      </h3>
                    </div>
                  </div>
                  <button
                    aria-label="Close report" onClick={() => setOpenAlert(null)}
                    className="p-1.5 rounded-xl bg-white/5 border border-white/5 text-[#9AA7B5] hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
                  >
                    <X size={15} />
                  </button>
                </div>

                {/* Modal Body (Scrollable) */}
                <div className="p-6 overflow-y-auto space-y-6 flex-1 custom-scrollbar">
                  <div className="rounded-xl overflow-hidden border border-white/5 bg-[#0B1220]">
                    <ReportImage key={openAlert.image_url} report={openAlert}/>
                  </div>

                  {/* Geopolitical Briefing Description */}
                  <div className="space-y-2">
                    <p className="text-[10px] font-black uppercase tracking-[0.2em] text-[#00C2FF]">Geopolitical Briefing</p>
                    {modalContentLoading ? (
                      <div className="flex flex-col items-center justify-center py-10 gap-3">
                        <Loader2 className="animate-spin text-[#00C2FF]" size={28} />
                        <p className="text-xs text-[#9AA7B5] animate-pulse">Extracting intelligence report...</p>
                      </div>
                    ) : (
                      <p className="text-sm leading-relaxed text-slate-300 whitespace-pre-wrap">
                        {modalContent || openAlert.title}
                      </p>
                    )}
                  </div>

                  {/* Incident Metadata Details */}
                  <div className="grid grid-cols-2 gap-4 p-4 rounded-xl text-xs bg-[#0B1220] border border-white/5">
                    <div>
                      <p className="font-semibold text-[10px] uppercase tracking-wider text-[#9AA7B5]">Publisher</p>
                      <div className="flex items-center gap-2 mt-1">
                        {openAlert.source_url && (
                          <img
                            src={`https://www.google.com/s2/favicons?sz=64&domain=${getDomain(openAlert.source_url)}`}
                            alt={openAlert.source}
                            className="w-4 h-4 rounded-sm"
                            onError={(e) => { e.currentTarget.style.display = 'none'; }}
                          />
                        )}
                        <p className="font-bold text-white">{openAlert.source || "GEO_RISK_ENGINE"}</p>
                      </div>
                    </div>
                    <div>
                      <p className="font-semibold text-[10px] uppercase tracking-wider text-[#9AA7B5]">Published Date</p>
                      <p className="font-bold mt-1 text-white">
                        {openAlert.published ? new Date(openAlert.published).toLocaleString() : "N/A"}
                      </p>
                    </div>
                    {openAlert.confidence != null && (
                      <div>
                        <p className="font-semibold text-[10px] uppercase tracking-wider text-[#9AA7B5]">Rule match score</p>
                        <p className="font-bold mt-1 text-[#00C2FF]">{Number(openAlert.confidence).toFixed(2)} / 1</p>
                      </div>
                    )}
                    {openAlert.intensity != null && (
                      <div>
                        <p className="font-semibold text-[10px] uppercase tracking-wider text-[#9AA7B5]">Threat Intensity</p>
                        <p className="font-bold mt-1 text-[#FF5C7A]">{(openAlert.intensity * 100).toFixed(0)}%</p>
                      </div>
                    )}
                    {openAlert.lat != null && openAlert.lon != null && (
                      <div className="col-span-2">
                        <p className="font-semibold text-[10px] uppercase tracking-wider text-[#9AA7B5]">Threat Coordinates</p>
                        <div className="flex items-center gap-1.5 mt-1">
                          <MapPin size={12} className="text-[#00C2FF]" />
                          <span className="font-mono text-xs text-slate-300">
                            {openAlert.lat.toFixed(5)}, {openAlert.lon.toFixed(5)}
                          </span>
                        </div>
                      </div>
                    )}
                  </div>
                </div>

                {/* Modal Actions Footer */}
                <div className="p-4 bg-[#101826] border-t border-white/5 flex flex-wrap items-center justify-end gap-2.5">
                  <button
                    onClick={() => {
                      if (openAlert.source_url) {
                        navigator.clipboard.writeText(openAlert.source_url);
                        toast.success("Article link copied!");
                      }
                    }}
                    className="px-4 py-2 bg-transparent border border-white/5 rounded-xl text-xs font-bold text-white hover:border-white/10 hover:bg-white/5 transition-colors cursor-pointer"
                  >
                    Copy Link
                  </button>
                  {openAlert.source_url && (
                    <button
                      onClick={() => {
                        try {
                          const hostname = new URL(openAlert.source_url).hostname;
                          window.open(`https://${hostname}`, '_blank', 'noreferrer');
                        } catch {
                          window.open(openAlert.source_url, '_blank', 'noreferrer');
                        }
                      }}
                      className="px-4 py-2 bg-[#0B1220] border border-white/5 rounded-xl text-xs font-bold text-slate-300 hover:text-white hover:border-white/10 transition-colors cursor-pointer"
                    >
                      Publisher Site
                    </button>
                  )}
                  {openAlert.source_url && (
                    <a
                      href={openAlert.source_url}
                      target="_blank"
                      rel="noreferrer"
                      className="px-4 py-2 rounded-xl text-xs font-black uppercase bg-[#00C2FF] hover:bg-[#26d0ff] text-[#081120] flex items-center gap-1 shadow-md transition-colors"
                    >
                      <span>Original Source</span>
                      <ExternalLink size={12} />
                    </a>
                  )}
                </div>
              </motion.div>
            </dialog>
          )}
        </AnimatePresence>

      </div>
    </div>
  );
};

export default NotificationsPage;
