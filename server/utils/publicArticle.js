const axios = require('axios');
const dns = require('node:dns').promises;
const net = require('node:net');
const ip = require('ipaddr.js');

module.exports = async function publicArticle(input, options) {
  if (typeof input !== 'string' || input.length > 2048) throw new Error('Invalid article URL');
  const url = new URL(input);
  if (url.protocol !== 'https:' || url.username || url.password || url.port ||
      net.isIP(url.hostname) || !url.hostname.includes('.')) throw new Error('Invalid article host');
  const records = await dns.lookup(url.hostname, { all: true, family: 4 });
  if (!records.length || records.some(r => ip.process(r.address).range() !== 'unicast')) {
    throw new Error('Public address required');
  }
  // Pin the validated address, retaining the hostname for TLS verification.
  return axios.get(url.href, {
    ...options, proxy: false, maxRedirects: 0, maxContentLength: 2_000_000,
    family: 4, lookup: (_host, opts, cb) => opts.all ? cb(null, records) : cb(null, records[0].address, 4)
  });
};
