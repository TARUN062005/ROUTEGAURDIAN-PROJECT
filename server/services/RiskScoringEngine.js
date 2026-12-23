const weather = require('./ai/WeatherAgent');
const traffic = require('./ai/TrafficAgent');
const news = require('./ai/NewsAgent');

exports.analyzeRisk = ({ reports, events, risk }) => {
  const factors = { weather: weather.analyze(reports), traffic: traffic.analyze(), news: news.analyze(events, risk) };
  const scores = [factors.weather.score, factors.news.score];
  // A conservative operational screen, separate from the Geo Engine's probability scale.
  return { factors, method: 'maximum-hazard-v1', degraded: scores.includes(null),
    finalScore: scores.includes(null) ? null : Math.max(...scores) };
};
