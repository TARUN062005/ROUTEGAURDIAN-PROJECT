const warning = 'Partial incident coverage: the result limit excluded some matching incidents.';

function coverage(mode) {
  const truncated = typeof mode?.truncated === 'boolean' ? mode.truncated : null;
  const evidenceCount = Array.isArray(mode?.events) ? mode.events.length : null;
  const evidenceComplete = truncated === true || mode?.degraded || evidenceCount === 0
    ? false : truncated === null || evidenceCount === null || !Number.isFinite(mode?.risk_score)
      ? null : true;
  return { truncated, evidenceCount, evidenceComplete };
}

module.exports = { coverage, warning };
