// No live traffic feed is configured. OSRM durations do not measure congestion.
exports.analyze = () => ({ status: 'UNAVAILABLE', score: null });
