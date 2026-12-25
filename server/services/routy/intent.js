const modes = {sea:'sea', maritime:'sea', ocean:'sea', ship:'sea', road:'road', truck:'road', ground:'road', air:'air', flight:'air', plane:'air'};
function parse(message, state={}, now=new Date()) {
  const fields = {};
  let text = message.trim().replace(/\s+/g,' ').replace(/[.!]+$/, '');
  // Read street addresses before extracting words such as "Road" as a mode.
  const address = text.match(/^(?:(?:change |set |update )?(origin|destination|source|from|to)[: ]+(?:to )?)?(.+)$/i);
  if (address && (state.mode || address[1]) && !/\s+to\s+|→|->/i.test(address[2])) {
    const [,label,value]=address;
    const key=label ? (/destination|^to$/i.test(label)?'destination':'origin')
      : !state.origin?'origin':!state.destination?'destination':null;
    const street=/,|\b\d{4,6}\b|^.+\s(?:road|street|avenue|lane|boulevard|rd|st)\.?$/i.test(value);
    if(key && street && value.length<=300 && /\p{L}/u.test(value) &&
       !/\b(?:by|via|switch to|change to)\s+(?:road|air|sea)$/i.test(value) &&
       !/^(?:cargo|ship|carrying|priority|actually,|(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]* \d)\b/i.test(value) &&
       !/^\d{4}-\d{2}-\d{2}$/.test(value)) return {[key]:value};
  }
  const monthDate = text.match(/\b(?:on )?(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:tember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?) (\d{1,2})(?:,? (\d{4}))?\b/i);
  if(monthDate){
    const [,month,day,year]=monthDate;
    const d=new Date(month+' '+day+' '+(year||now.getUTCFullYear())+' UTC');
    if(d.getUTCDate()===Number(day)){
      if(!year && d.toISOString().slice(0,10)<now.toISOString().slice(0,10)) d.setUTCFullYear(d.getUTCFullYear()+1);
      fields.date=d.toISOString().slice(0,10);
      text=text.replace(monthDate[0],'').trim();
    }
  }
  const weight = text.match(/\b\d+(?:\.\d+)?\s*(?:kg|tonnes?|tons?|containers?|pallets?)\b(?:\s+(?:of )?[\p{L} ]+?)?(?=\s+(?:from|by|via|tomorrow|on|at)\b|$)/iu);
  if(weight){
    fields.cargo=weight[0];
    text=text.replace(weight[0],'').replace(/\b(?:ship|carrying|cargo)\s*(?=from\b|$)/i,'').trim();
  }
  // Protect street suffixes when parsing both endpoints in one message.
  const streets=[];
  text=text.replace(/(\p{L}+) (road)(?=,| to )/giu,(all,prefix,street)=>
    /^(by|via|using|use)$/i.test(prefix)?all:prefix+' __STREET'+(streets.push(street)-1)+'__');
  const mode = text.match(/\b(sea|air|road|truck|maritime|ocean|flight|ground|plane)\b/i)
    || text.match(/^(ship)$/i);
  if (mode) fields.mode = modes[mode[1].toLowerCase()];
  text = text.replace(/\b(?:by |via |using |switch to |change (?:mode )?to |use )?(sea|air|road|truck|maritime|ocean|flight|ground|plane)\b(?: freight)?/ig,' ')
    .replace(/\b(?:on )?(asap|today|tomorrow|\d{4}-\d{2}-\d{2}|(?:next )?(?:mon|tues|wednes|thurs|fri|satur|sun)day)\b/i,(_,day)=>{
      const d = day.toLowerCase().replace(/^next /,'');
      const index = ['sun','mon','tue','wed','thu','fri','sat'].indexOf(d.slice(0,3));
      const delta = index<0 ? Number(d==='tomorrow') : (index-now.getUTCDay()+7)%7 || 7;
      fields.date = d==='asap'?'ASAP': /^\d/.test(d)?d:new Date(+now+delta*86400000).toISOString().slice(0,10);
      return ' ';
    })
    .replace(/\b(?:at )?((?:[01]?\d|2[0-3]):[0-5]\d|morning|evening|afternoon)\b/i,(_,t)=>{
      fields.time=t; return ' ';
    })
    .replace(/\b(?:priority[: ]+)?(express|urgent|standard|economy|fastest|cheapest|safest)\b/i,(_,p)=>{
      fields.priority=p.toLowerCase(); return ' ';
    })
    .replace(/\b(?:cargo[: ]+|carrying |ship (?=\d))(.+?)(?=\s+from\b|$)/i,(_,c)=>{
      fields.cargo=c.trim(); return ' ';
    }).trim().replace(/^(?:please )?(?:plan |create |book |find |send |ship |a |route |shipment |freight )+/i,'').trim();
  text = text.replace(/\s+/g,' ').replace(/^(?:actually|instead|please)[, ]+/i,'').replace(/\s+instead$/i,'').trim();
  const correction = text.match(/^(?:change |set |update )?(origin|destination|source|from|to)[: ]+(?:to )?(.+)$/i);
  const pair = text.replace(/^.*?\bfrom /i,'').split(/\s+to\s+|\s*(?:→|->)\s*/i);
  const set = (key,value)=>{
    const name=value.replace(/__STREET(\d+)__/g,(match,i)=>streets[i]||match).trim().replace(/[, ]+$/,'');
    if (/^[\p{L}\d][\p{L}\p{M}\d .,'’()/#-]{0,299}$/u.test(name) && !/^(ship|route|shipment|yes|confirm|save|ok|no|thanks|please)$/i.test(name)) fields[key]=name;
  };
  if (correction && !/^from .+ to /i.test(text)) {
    set(/destination|^to$/i.test(correction[1])?'destination':'origin',correction[2]);
  } else if (pair.length===2) {
    set('origin',pair[0]); set('destination',pair[1]);
  } else if (!Object.keys(fields).length && state.mode && (!state.origin || !state.destination)) {
    set(state.origin?'destination':'origin',text);
  }
  return fields;
}
module.exports={parse};
