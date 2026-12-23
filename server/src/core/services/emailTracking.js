module.exports = function emailTracking(result) {
  if (result?.skipped) return { status: 'skipped', sentAt: null };
  if (result?.queued) return { status: 'queued', sentAt: null };
  if (result?.success === true && result.messageId) return { status: 'sent', sentAt: new Date() };
  return { status: 'failed', sentAt: null };
};
