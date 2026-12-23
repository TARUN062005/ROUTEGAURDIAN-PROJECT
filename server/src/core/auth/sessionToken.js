const { createHash } = require('node:crypto');
const digest = token => createHash('sha256').update(token).digest('hex');
// Allow existing sessions to expire or migrate at their next rotation.
const matches = (stored, token) => !!token && (stored === digest(token) || stored === token);
module.exports = { digest, matches };
