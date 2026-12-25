// Only confirmed, owner-scoped summaries. Never persist coordinates or chat here.
export function loadRouteHistory(owner){
  if(!owner)return [];
  try{return JSON.parse(localStorage.getItem('rg_history:'+owner)||'[]');}
  catch{return [];}
}
export function saveRouteToHistory({shipment}){
  if(!shipment?.id || !shipment.userId)return null;
  const {id,userId,mode,createdAt}=shipment;
  const entry={id,mode,timestamp:Date.parse(createdAt),
    origin:shipment.origin.split(',')[0],destination:shipment.destination.split(',')[0]};
  try{
    const previous=loadRouteHistory(userId).filter(item=>item.id!==id);
    localStorage.setItem('rg_history:'+userId,JSON.stringify([entry,...previous].slice(0,10)));
    return entry;
  }catch{return null;}
}
