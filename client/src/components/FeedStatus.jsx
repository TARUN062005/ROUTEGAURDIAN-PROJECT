function timestamp(value) {
  return Number.isFinite(Date.parse(value)) ? new Date(value).toLocaleString() : null;
}

export default function FeedStatus({feed}) {
  if(!feed) return <p role="status">Checking the incident feed…</p>;
  const {worker,status}=feed;
  const last=timestamp(worker?.lastWrite);
  const check=timestamp(worker?.completed);
  const note={recent:'Last check',stale:'Updates delayed since',errors:'Ingestion errors at'}[worker?.status];
  const message=status==='unavailable'?'Incident feed unavailable.':
    status==='cached'?'Showing cached reports.':status==='empty'?'No matching reports in the last 72 hours.':'Reports from the last 72 hours.';
  return <p role="status" className="text-sm text-slate-300 leading-relaxed">
    {worker?.staleSources?.length > 0 && <strong>Stale or missing updates: {worker.staleSources.join(', ')}. </strong>}
    {message} {note && check ? note+' '+check+'.' : 'Update status unknown.'}
    {last && ' Last import '+last+'.'}
  </p>;
}
