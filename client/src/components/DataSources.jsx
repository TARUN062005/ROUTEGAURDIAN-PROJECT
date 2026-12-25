const sources = [
  ['Road', 'TomTom can calculate truck routes. OSRM provides driving estimates without truck restrictions. Times exclude live traffic.'],
  ['Sea', 'Searoute estimates a shipping path between ports. It does not track a vessel.'],
  ['Air', 'The line estimates a great-circle path between airports.'],
  ['Risk', 'Nearby reports are scored with rules. Fixed corridor zones describe geography, not current incidents. Missing evidence leaves risk unassessed.'],
  ['Routy', 'Rules handle route details. When configured, AI can select a read-only lookup or highlight evidence. Saving a shipment requires confirmation.'],
  ['Weather', 'Open-Meteo provides model forecasts. Coverage depends on travel time and location.']
];

export default function DataSources() {
  return <details className="px-4 py-3 border-t border-slate-700 text-sm text-slate-300">
    <summary className="cursor-pointer py-2 font-semibold">Sources and limitations</summary>
    <dl>{sources.map(([label,description])=><div className="py-2" key={label}>
      <dt className="font-semibold text-white">{label}</dt>
      <dd className="mt-1 leading-relaxed">{description}</dd>
    </div>)}</dl>
  </details>;
}
