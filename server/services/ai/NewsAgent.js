exports.analyze = (events = [], risk) => {
  const unique = new Map();
  for (const e of events) {
    const id = e.canonical_event_id || e.event_id;
    if (!id || e.seeded || e.provider === 'seed' || !Number.isFinite(Date.parse(e.published_at))) continue;
    unique.set(id, {
      id, provider: e.provider, url: e.source_url, publishedAt: e.published_at,
      ingestedAt: e.ingested_at, confidence: e.confidence, credibility: e.credibility,
      status: e.corroboration_count > 1 ? 'CORROBORATED' : 'UNVERIFIED'
    });
  }
  const available = unique.size && Number.isFinite(risk) && risk >= 0 && risk <= 100;
  return { status: available ? 'REPORTED' : 'UNAVAILABLE',
    score: available ? risk / 100 : null, evidence: [...unique.values()] };
};
