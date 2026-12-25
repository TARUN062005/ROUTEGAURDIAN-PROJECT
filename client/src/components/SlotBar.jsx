import {useState} from 'react';
const fields={mode:'Mode',origin:'Origin',destination:'Destination',date:'Date',time:'Time',cargo:'Cargo',priority:'Priority'};
export default function SlotBar({state,edit,plan,busy,cancel}){
 const [field,select]=useState('');
 const [edited,setEdited]=useState({});
 return <section className="slots" aria-label="Route details">
 <div>{Object.entries(fields).map(([key,label])=>{
   const point=key==='origin'?state.confirmedSource:key==='destination'?state.confirmedDest:null;
   const status=point?'Resolved':edited[key]===state[key]&&state[key]?'Typed':state[key]?'Entered':'Missing';
   return <button type="button" disabled={busy} key={key} title={label+' / '+status} aria-pressed={field===key}
      onClick={()=>select(field===key?'':key)}>{label}<small>{point?'Resolved':status} {state[key]||''}</small></button>;
 })}</div>
 {field&&<form key={field} onSubmit={e=>{
   e.preventDefault();
   const value=new FormData(e.target).get('value').trim();
   edit({[field]:value||null,...(['mode','origin'].includes(field)?{confirmedSource:null}:{}),
     ...(['mode','destination'].includes(field)?{confirmedDest:null}:{})});
   setEdited({...edited,[field]:value});select('');
 }}>
 <label>{fields[field]}{field==='mode'?<select name="value" defaultValue={state.mode==='ship'?'sea':state.mode==='truck'?'road':state.mode||'road'}><option value="road">Road</option><option value="air">Air</option><option value="sea">Sea</option></select>:
 <input type={['date','time'].includes(field)?field:'text'} maxLength={300} name="value" defaultValue={state[field]||''}/>}</label>
 <button className="primary">Apply</button></form>}
 <button disabled={busy} onClick={plan}>{state.origin&&state.destination?'Compare routes in planner':'Use the planner'}</button>
 {busy&&<button onClick={cancel}>Cancel request</button>}
 </section>
}
