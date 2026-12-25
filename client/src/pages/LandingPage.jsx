import {Component,lazy,Suspense,useState,useEffect,useRef} from 'react';
import {Link,useNavigate} from 'react-router-dom';
import {Compass,ArrowRight} from 'lucide-react';
import axios from 'axios';
import BASE_URL from '../lib/apiBase';
import {stamp,routeColors} from '../lib/routeOptions';
import {useAuth} from '../lib/auth/hooks/useAuth';
import FeedStatus from '../components/FeedStatus';

const Globe=lazy(()=>import('../components/LandingGlobe'));
const examples=['Mumbai to Singapore','Delhi to Hyderabad','Chennai to Dubai'];
class ChartFallback extends Component {
 state={failed:false};
 static getDerivedStateFromError(){return {failed:true};}
 render(){return this.state.failed?null:this.props.children;}
}
function Chart({active}){
 const ref=useRef(null);
 const [visible,show]=useState(false);
 useEffect(()=>{
   const query=matchMedia('(prefers-reduced-motion: reduce), (max-width: 640px)');
   if(navigator.connection?.saveData||navigator.deviceMemory<4||!document.createElement('canvas').getContext('webgl2'))return;
   const observer=new IntersectionObserver(([entry])=>show(entry.isIntersecting&&!query.matches));
   const watch=()=>{observer.disconnect();observer.observe(ref.current);};
   watch();query.addEventListener('change',watch);
   return ()=>{query.removeEventListener('change',watch);observer.disconnect();};
 },[]);
 return <div ref={ref} className="chart" role="img" aria-label={'Example freight routes. '+examples[active]}>
 <div className="poster"/>{visible&&<ChartFallback><Suspense fallback={null}><Globe active={active}/></Suspense></ChartFallback>}
 </div>
}
export default function LandingPage(){
  const { user, loading } = useAuth();
  const navigate = useNavigate();
  const [feed,setFeed]=useState(null);
  const [incidents, setIncidents] = useState([]);
  const [fetchingIncidents, setFetchingIncidents] = useState(true);
  const [activePreset, setActivePreset] = useState(0);

  useEffect(() => {
    if (!loading && user) {
      navigate('/dashboard', { replace: true });
    }
  }, [user, loading, navigate]);

  useEffect(() => {
    const fetchIncidents = async () => {
      try {
        const res = await axios.get(`${BASE_URL}/api/auth/intelligence-preview`,{timeout:6500});
        if (res.data?.success && Array.isArray(res.data.incidents)) {
          setIncidents(res.data.incidents);
          setFeed(res.data);
        }
      } catch (err) {
        setFeed({status:'unavailable'});
        console.warn('Failed to load intelligence preview:', err.message);
      } finally {
        setFetchingIncidents(false);
      }
    };
    fetchIncidents();
  }, []);


 return <main className="chart-home">
 <header><strong><Compass/>RouteGuardian</strong><a href="#reports">Incident reports</a><Link to="/auth">Sign in</Link></header>
 <section className="chart-hero"><div><h1>Which route is worth the extra time?</h1>
 <p>Compare road, sea and air routes. See where weather or nearby incidents could change your plan, and where evidence is missing.</p>
 <Link className="primary" to="/auth">Open dashboard <ArrowRight size={18}/></Link>
 <div className="example-ports"><h2>Example passages</h2>{examples.map((name,i)=><button key={name} onClick={()=>setActivePreset(i)} aria-pressed={i===activePreset}>
 <i style={{background:routeColors[i]}}/>{name}<span>{['Sea','Road','Air'][i]}</span></button>)}</div>
 </div><Chart active={activePreset}/></section>
 <section className="example-plan"><h2>Example comparison / Depot North to Yard South</h2>
 <p>A is fastest at 7 h 10 min. B takes 45 min longer with lower exposure (21 vs 38). C lacks weather coverage.</p></section>
 <section id="reports"><h2>Incident reports</h2>
 {fetchingIncidents?<p role="status">Checking reports...</p>:<FeedStatus feed={feed}/>}
 {incidents.map((item,i)=><article key={i}><time>{stamp(item.published_at)}</time><h3>{item.headline}</h3>
 {item.source_url?.startsWith('https://')?<a href={item.source_url} rel="noreferrer" target="_blank">{item.publisher||'Open report'}</a>:item.publisher}</article>)}
 </section>
 <footer>Save a shipment to revisit the assessment later. <Link to="/auth">Plan a route</Link></footer>
 </main>
}
