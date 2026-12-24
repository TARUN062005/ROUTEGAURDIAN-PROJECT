export const saveRouteToHistory = (route) => {
  try {
    const existing = JSON.parse(localStorage.getItem('routeguardian_routes') || '[]');
    const entry = {
      id: route.shipment?.id ?? Date.now(),
      origin: route.state?.origin || route.source?.display_name?.split(',')[0] || 'Unknown',
      destination: route.state?.destination || route.destination?.display_name?.split(',')[0] || 'Unknown',
      mode: route.state?.mode || 'sea',
      date: route.state?.date || null,
      cargo: route.state?.cargo || null,
      riskScore: route.shipment?.riskScore ?? route.riskScore ?? null,
      severity: route.severity || null,
      timestamp: Date.now(),
      source: route.source,
      dest: route.destination,
    };
    const updated = [entry, ...existing.filter(r=>r.id!==entry.id)].slice(0, 20);
    localStorage.setItem('routeguardian_routes', JSON.stringify(updated));
    return entry;
  } catch { return null; }
};

export const loadRouteHistory = () => {
  try { return JSON.parse(localStorage.getItem('routeguardian_routes') || '[]'); } catch { return []; }
};

export const clearRouteHistory = () => {
  try { localStorage.removeItem('routeguardian_routes'); } catch { /* storage may be disabled */ }
};