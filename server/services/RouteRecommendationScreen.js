// Recommendations only. A risk screen cannot authorize shipment mutations.
exports.evaluate = optimization => ({
  action: optimization.degraded || !optimization.bestRoute ? 'MANUAL_REVIEW' : 'REVIEW_PROVIDER_ROUTE',
  candidate: optimization.bestRoute?.id ?? null,
  requiresConfirmation: true
});
