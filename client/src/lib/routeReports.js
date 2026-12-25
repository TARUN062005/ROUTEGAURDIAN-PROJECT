// Carry only links from the most recent assessment across client-side navigation.
let assessment;
export function rememberReports(owner,events) {
  assessment=owner && Array.isArray(events)
    ? {owner,links:new Set(events.map(event=>event.source_url).filter(Boolean))}
    : null;
}
export function reportLinks(owner) {
  return owner && assessment?.owner===owner ? assessment.links : null;
}
