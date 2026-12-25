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

 const [visible]=useState(()=>!navigator.connection?.saveData && !!document.createElement('canvas').getContext('webgl2'));
 return <div className="chart" aria-label="Sample freight network">
 <div className="poster"/>{visible&&<ChartFallback><Suspense fallback={null}><Globe/></Suspense></ChartFallback>}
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
 <header><strong><Compass/>RouteGuardian</strong>
 <nav><a href="#preview">Intelligence preview</a><a href="#reports">Incident reports</a><a href="#sources">Data sources</a></nav>
 <Link to="/auth">Sign in</Link><Link className="primary" to="/auth">Open dashboard <ArrowRight size={16}/></Link></header>
 <section id="preview" className="chart-hero"><div className="hero-copy">
 <h1>Which route is worth the extra time?</h1>
 <p>Compare freight routes by road, sea and air. Weigh travel time against weather and reported disruptions along each route.</p>
 <div className="hero-actions"><Link className="primary" to="/auth">Open dashboard <ArrowRight size={17}/></Link>
 <a href="#reports">Explore reports</a></div>
 <div className="passage-key"><span>Road</span>Truck routes <span>Sea</span>Shipping lanes <span>Air</span>Air corridors</div>
 <p className="sample-note">Sample passages · Mumbai to Singapore, Chennai to Dubai and Rotterdam to Singapore. Risk markers and rotation speed are illustrative.</p>
 </div><Chart/></section>
 <section id="reports"><h2>Incident reports</h2>
 {fetchingIncidents?<p role="status">Checking reports...</p>:<FeedStatus feed={feed}/>}
 {incidents.map((item,i)=><article key={i}><time>{stamp(item.published_at)}</time><h3>{item.headline}</h3>
 {item.source_url?.startsWith('https://')?<a href={item.source_url} rel="noreferrer" target="_blank">{item.publisher||'Open report'}</a>:item.publisher}</article>)}
 </section>
 <footer id="sources">Earth imagery by <a href="https://science.nasa.gov/earth/earth-observatory/earth-at-night/maps/">NASA Earth Observatory, Black Marble (2016)</a> and Natural Earth. <Link to="/auth">Plan a route</Link></footer>
 </main>
}
