import {Component,lazy,Suspense,useState,useEffect} from 'react';
import {Link,useNavigate} from 'react-router-dom';
import {Compass,ArrowRight} from 'lucide-react';
import axios from 'axios';
import BASE_URL from '../lib/apiBase';
import {stamp} from '../lib/routeOptions';
import {useAuth} from '../lib/auth/hooks/useAuth';
import FeedStatus from '../components/FeedStatus';

const Globe=lazy(()=>import('../components/LandingGlobe'));
class ChartFallback extends Component {
 state={failed:false};
 static getDerivedStateFromError(){return {failed:true};}
 render(){return this.state.failed?null:this.props.children;}
}
function Chart(){

 const [visible,show]=useState(false);
 useEffect(()=>{
   const query=matchMedia('(prefers-reduced-motion: reduce), (max-width: 640px)');
   if(navigator.connection?.saveData||navigator.deviceMemory<4||!document.createElement('canvas').getContext('webgl2'))return;

   const watch=()=>show(!query.matches);
   watch();query.addEventListener('change',watch);
   return ()=>{query.removeEventListener('change',watch);};
 },[]);
 return <div className="chart" role="img" aria-label="World globe">
 <div className="poster"/><div className="bearing-ring" aria-hidden="true"/>{visible&&<ChartFallback><Suspense fallback={null}><Globe/></Suspense></ChartFallback>}
 </div>
}
export default function LandingPage(){
  const { user, loading } = useAuth();
  const navigate = useNavigate();
  const [feed,setFeed]=useState(null);
  const [incidents, setIncidents] = useState([]);
  const [fetchingIncidents, setFetchingIncidents] = useState(true);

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
 <section className="chart-hero"><div><h1>Compare routes.<br/><em>Understand risk.</em></h1>
 <p>Plan by road, sea or air with weather, incident reports and clear coverage gaps.</p>
 <Link className="primary" to="/auth">Open dashboard <ArrowRight size={18}/></Link>
 </div><Chart/></section>
 <section id="reports"><h2>Incident reports</h2>
 {fetchingIncidents?<p role="status">Checking reports...</p>:<FeedStatus feed={feed}/>}
 {incidents.map((item,i)=><article key={i}><time>{stamp(item.published_at)}</time><h3>{item.headline}</h3>
 {item.source_url?.startsWith('https://')?<a href={item.source_url} rel="noreferrer" target="_blank">{item.publisher||'Open report'}</a>:item.publisher}</article>)}
 </section>
 <footer>Save a shipment to revisit the assessment later. <Link to="/auth">Plan a route</Link></footer>
 </main>
}
