// @ts-check
export const mapModeName = (m) => {
  if (!m) return 'Unknown';
  const l = m.toLowerCase();
  if (l === 'sea' || l === 'ship') return 'Sea';
  if (l === 'air') return 'Air';
  if (l === 'road' || l === 'truck') return 'Road';
  return m;
};

