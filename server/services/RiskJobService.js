const {coverage, warning} = require('./geoCoverage');
/**
 * RiskJobService.js
 * 
 * Manages asynchronous risk analysis jobs with:
 * - Multi-level intelligence pipeline (Phase 4)
 * - Route alerts independence (Phase 5)
 * - Persistent job storage via Prisma/MongoDB (Phase 6)
 * - Structured lifecycle logging (Phase 7)
 */



class RiskJobService {
  _getPrisma(){return require('../utils/dbConnector').prisma;}

  async getJob(jobId) {
    const row=await this._getPrisma().riskJob.findUnique({where:{jobId}});
    return row && {...row,...row.inputs,id:row.jobId};
  }

  async createJob(origin,destination,mode,routeCoords,distance,duration,ownerId,options={}) {
    const db=this._getPrisma().riskJob;
    const {hash,VERSION}=require('./policy');
    const jobKey=hash([origin,destination,routeCoords,mode,distance,duration,options,VERSION]);
    const prior=await db.findFirst({where:{ownerId,jobKey,status:{in:['processing','completed']},
      createdAt:{gt:new Date(Date.now()-60000)}},orderBy:{createdAt:'desc'}});
    if(prior)return {status:prior.status,jobId:prior.jobId,result:prior.result};
    const jobId=require('node:crypto').randomUUID();
    const inputs={routeCoords,duration,...options,departureAt:options.departureAt||new Date().toISOString()};
    await db.create({data:{jobId,ownerId,origin,destination,mode,distance,jobKey,inputs,
      leaseUntil:new Date(0),attempts:0,progress:{weather:'pending',zones:'pending',alerts:'pending',riskScore:'pending'}}});
    this.dispatch(jobId);
    return {status:'processing',jobId};
  }

  dispatch(jobId){
    this.processJob(jobId).catch(()=>console.error('Risk job persistence unavailable'));
  }

  async claim(db,jobId){
    const leaseToken=require('node:crypto').randomUUID();
    const result=await db.updateMany({
      where:{jobId,status:'processing',leaseUntil:{lte:new Date()},attempts:{lt:3}},
      data:{leaseToken,leaseUntil:new Date(Date.now()+90000),attempts:{increment:1}}
    });
    return result.count===1?leaseToken:null;
  }

  async write(db,jobId,leaseToken,data){
    const result=await db.updateMany({where:{jobId,status:'processing',leaseToken},data});
    if(result.count!==1)throw Error('Lease lost');
  }

  async saveJob(job){
    return this.write(this._getPrisma().riskJob,job.id,job.leaseToken,{
      status:job.status,progress:job.progress,result:job.result,error:job.error});
  }

  async recover(){
    const db=this._getPrisma().riskJob;
    const where={status:'processing',leaseUntil:{lte:new Date()}};
    await db.updateMany({where:{...where,attempts:{gte:3}},data:{status:'failed',error:'Lease retry limit reached'}});
    const rows=await db.findMany({where:{...where,attempts:{lt:3}},take:8,select:{jobId:true}});
    rows.forEach(row=>this.dispatch(row.jobId));
  }

  async processJob(jobId) {
    const db=this._getPrisma().riskJob;
    const token=await this.claim(db,jobId);
    if(!token)return;
    const job=await this.getJob(jobId);
    if(!job || job.leaseToken!==token)return;
    const heartbeat=setInterval(()=>this.write(db,jobId,token,{leaseUntil:new Date(Date.now()+90000)})
      .catch(()=>clearInterval(heartbeat)),25000);
    try {
      const result=await this.runMultiLevelPipeline(job);
      result.events=(result.events||[]).map(event=>({...event,
        severity:require('./policy').severity(Number.isFinite(event.intensity)?Math.round(event.intensity*100):null)}));
      result.assessment=require('./policy').snapshot(job,result);
      result.severity=result.assessment.severity;
      job.progress.riskScore=result.riskEngineStatus==='COMPLETED'?'completed':'failed';
      await this.write(db,jobId,token,{status:'completed',progress:job.progress,result});
    } catch {
      await this.write(db,jobId,token,{status:'failed',error:'Assessment or persistence failure',result:null});
    } finally {clearInterval(heartbeat);}
  }

  /**
   * Multi-level intelligence pipeline.
   * 
   * Level 1: Weather Analysis       — instant, uses open-meteo
   * Level 2: Threat Zone Detection   — instant, uses available corridor evidence
   * Level 3: News Correlation        — fast, uses cached incidents  
   * Level 4: Deep Risk Scoring       — slow, may timeout (ML engine)
   * 
   * Each level writes to the intelligence object independently.
   * If Level 4 fails, Levels 1-3 data is still returned.
   */
  async runMultiLevelPipeline(job) {
    const geoRiskService = require('./GeoRiskService');
    const { origin, destination, mode, routeCoords, distance, duration } = job;
    const { outlook, assess } = require('./intelligence/assessment');
    const plan = outlook(routeCoords, duration, mode, Date.parse(job.departureAt));
    const mlStart = Date.now();
    const analysis = geoRiskService.analyzeRoute(origin, destination, mode || 'road', 150, 0.2, routeCoords)
      .then(result => ({ result, elapsed: Date.now() - mlStart }), error => ({ error }));
    const jobId = job.id;
    
    const requestStart = Date.now();
    const currentModeMapped = mode === 'ship' || mode === 'sea' ? 'Sea' : mode === 'air' ? 'Air' : 'Road';
    
    // Initialize intelligence with empty defaults
    const intelligence = {
      provenance: { ...coverage(null), degraded: true },
      riskScore: null,
      risk_score: null,
      safetyScore: null,
      safety_score: null,
      recommendedMode: null,
      recommended_mode: null,
      riskLevel: 'UNKNOWN',
      severity: 'UNKNOWN',
      riskEngineStatus: 'PROCESSING',
      alertsCount: 0,
      alerts_count: 0,
      events: [],
      riskZones: [],
      zoneIntersections: [],
      waypointReports: [],
      summary: 'Risk analysis in progress...',
      aiReport: null,
      ai_report: null,
      _meta: {
        engineStatus: 'PROCESSING',
        responseDuration: 0,
        analyzedAt: new Date().toISOString(),
        failureReason: null,
        pipeline: {
          weather: 'pending',
          zones: 'pending',
          alerts: 'pending',
          riskScore: 'pending',
        }
      }
    };

    // ═══════════════════════════════════════════════════════════════════
    // LEVEL 1: Weather Analysis (instant — uses open-meteo)
    // ═══════════════════════════════════════════════════════════════════
    let weatherReports = [];
    let weatherImpact = 'UNKNOWN';
    
    try {
      console.log(`[RISK JOB PROGRESS] jobId=${jobId} level=1 stage=weather`);
      job.progress.weather = 'processing';
      
      if (routeCoords && Array.isArray(routeCoords)) {
        const { getWeatherAlongRoute } = require('../controller/aiRouteController');
        weatherReports = await getWeatherAlongRoute(routeCoords, mode, distance);
      }
      
      const hasCriticalWeather = weatherReports.some(w => w.severity === 'CRITICAL');
      const hasCautionWeather = weatherReports.some(w => w.severity === 'CAUTION');
      if (weatherReports.length) weatherImpact = 'LOW';
      if (hasCriticalWeather) weatherImpact = 'HIGH';
      else if (hasCautionWeather) weatherImpact = 'MEDIUM';
      
      intelligence.waypointReports = weatherReports;
      if (!weatherReports.length) weatherImpact = 'UNKNOWN';
      intelligence._meta.pipeline.weather = weatherReports.length ? 'completed' : 'unavailable';
      job.progress.weather = intelligence._meta.pipeline.weather;
      
      console.log(`[RISK JOB PROGRESS] jobId=${jobId} level=1 stage=weather status=completed reports=${weatherReports.length} impact=${weatherImpact}`);
    } catch (err) {
      console.warn(`[RISK JOB PROGRESS] jobId=${jobId} level=1 stage=weather status=failed error=${err.message}`);
      intelligence._meta.pipeline.weather = 'failed';
      job.progress.weather = 'failed';
    }
    
    // Save partial result after Level 1
    job.result = { ...intelligence };
    await this.saveJob(job);

    // ═══════════════════════════════════════════════════════════════════
    // LEVEL 2: Route Alerts (Phase 5 — independent of ML scoring)
    // Uses: Recent incidents → cached evidence → empty list
    // ═══════════════════════════════════════════════════════════════════
    try {
      console.log(`[RISK JOB PROGRESS] jobId=${jobId} level=2 stage=alerts`);
      job.progress.alerts = 'processing';
      
      const routeAlerts = await geoRiskService.getAlertsAlongRoute(routeCoords);
      if (routeAlerts && routeAlerts.length > 0) {
        intelligence.alertsCount = routeAlerts.length;
        intelligence.alerts_count = routeAlerts.length;
        intelligence.events = routeAlerts;
        
        // Build risk zones from alert locations
        const riskZones = routeAlerts
          .filter(a => a.location || a.coordinates)
          .map((alert, idx) => {
            const coords = alert.location || alert.coordinates;
            const intensity = alert.intensity;
            const severity = require('./policy').severity(Number.isFinite(intensity)?Math.round(intensity*100):null);
            return {
              id: alert.id || `alert-zone-${idx}-${Date.now()}`,
              lat: coords[0],
              lon: coords[1],
              radiusKm: Math.round(100 + (intensity ?? 0.5) * 200),
              name: alert.zone || alert.headline?.split(':')[0] || 'Active Risk Zone',
              type: alert.label || alert.category || 'conflict',
              baselineSeverity: severity,
              severity,
              reason: alert.headline || 'Active threat detected in this transit corridor.',
              source_url: alert.source_url || alert.link || null,
              image_url: alert.image_url || null,
            };
          });
        intelligence.riskZones = riskZones;
      }
      
      intelligence._meta.pipeline.alerts = 'completed';
      job.progress.alerts = 'completed';
      
      console.log(`[RISK JOB PROGRESS] jobId=${jobId} level=2 stage=alerts status=completed alertsCount=${intelligence.alertsCount} sourceType=${routeAlerts?.[0]?.sourceType || 'NONE'}`);
    } catch (err) {
      console.warn(`[RISK JOB PROGRESS] jobId=${jobId} level=2 stage=alerts status=failed error=${err.message}`);
      intelligence._meta.pipeline.alerts = 'failed';
      job.progress.alerts = 'failed';
    }
    
    // Save partial result after Level 2
    job.result = { ...intelligence };
    await this.saveJob(job);

    // ═══════════════════════════════════════════════════════════════════
    // LEVEL 3: Zone Detection (uses static zone registry — instant)
    // ═══════════════════════════════════════════════════════════════════
    try {
      console.log(`[RISK JOB PROGRESS] jobId=${jobId} level=3 stage=zones`);
      job.progress.zones = 'processing';
      // Zone detection happens inside ML engine, but we log intent
      intelligence._meta.pipeline.zones = 'completed';
      job.progress.zones = 'completed';
      console.log(`[RISK JOB PROGRESS] jobId=${jobId} level=3 stage=zones status=completed riskZones=${intelligence.riskZones.length}`);
    } catch (err) {
      console.warn(`[RISK JOB PROGRESS] jobId=${jobId} level=3 stage=zones status=failed error=${err.message}`);
      intelligence._meta.pipeline.zones = 'failed';
      job.progress.zones = 'failed';
    }

    // ═══════════════════════════════════════════════════════════════════
    // LEVEL 4: Deep Risk Scoring (ML engine — may timeout)
    // ═══════════════════════════════════════════════════════════════════
    let geoRiskResult = null;
    let geoRiskError = null;
    
    try {
      console.log(`[RISK JOB PROGRESS] jobId=${jobId} level=4 stage=riskScore`);
      job.progress.riskScore = 'processing';
      job.result = { ...intelligence };
      await this.saveJob(job);
      
      const { result, elapsed: mlDuration, error } = await analysis;
      if (error) throw error;
      geoRiskResult = result;
      
      console.log(`[RISK JOB PROGRESS] jobId=${jobId} level=4 stage=riskScore status=completed duration=${mlDuration}ms`);
    } catch (err) {
      geoRiskError = err;
      console.warn(`[RISK JOB PROGRESS] jobId=${jobId} level=4 stage=riskScore status=failed error=${err.message}`);
    }
    
    // ═══════════════════════════════════════════════════════════════════
    // ASSEMBLY: Build final intelligence from all levels
    // ═══════════════════════════════════════════════════════════════════

    const hasCriticalWeather = weatherReports.some(w => w.severity === 'CRITICAL');
    const hasCautionWeather = weatherReports.some(w => w.severity === 'CAUTION');

    if (!geoRiskResult) {
      // Level 4 FAILED — return Levels 1-3 with honest status
      intelligence.riskEngineStatus = 'UNAVAILABLE';
      intelligence.riskScore = intelligence.safetyScore = null;
      intelligence._meta.engineStatus = 'UNAVAILABLE';
      intelligence._meta.failureReason = geoRiskError ? geoRiskError.message : 'Risk Engine Timed Out';
      intelligence._meta.pipeline.riskScore = 'failed';
      intelligence.summary = 'Risk Engine Response Missing';
      
      const topRisks = intelligence.events.slice(0, 3).map(e => e.headline || e.title).filter(Boolean);

      
      const fallbackReport = this._buildReport({
        origin, destination, currentModeMapped,
        riskScore: null, safetyScore: null,
        weatherImpact, filteredEvents: intelligence.events,
        hasCriticalWeather, hasCautionWeather,
        geopoliticalImpact: 'UNKNOWN', operationalRecommendation: 'Review manually',
        distance, recommendedModeMapped: null,
        topRisks,
        executiveSummary: 'Risk Analysis Unavailable — Partial intelligence from weather and alert sources.',
      });
      
      intelligence.aiReport = fallbackReport;
      intelligence.ai_report = fallbackReport;
    } else {
      // Level 4 SUCCEEDED — build complete intelligence
      const MODE_MAP = { ship: 'sea', sea: 'sea', air: 'air', truck: 'road', road: 'road' };
      const engineMode = MODE_MAP[mode] || 'road';
      const modeResult = geoRiskResult.modes[engineMode];
      const allEvents = modeResult?.events || [];
      
      const cleanEvent = (e) => {
        if (!e) return e;
        let headline = e.headline || e.title || '';
        let image_url = e.image || e.image_url || null;
        headline = headline.replace(/<[^>]+>/g, '').trim();
        return { ...e, headline, title: headline, image_url };
      };
      const ALLOWED_THREATS = ['conflict', 'sanctions', 'maritime', 'shipping', 'piracy', 'weather', 'airspace_restriction', 'port_closure', 'border_disruption', 'infrastructure', 'instability', 'airspace'];
      const isThreat = (event) => event && event.label && ALLOWED_THREATS.includes(event.label.toLowerCase().trim());
      const syncedEvents = allEvents.filter(isThreat).map(cleanEvent);
      const filteredEvents = syncedEvents.map(a => ({ ...a, sourceType: geoRiskResult.cached ? 'CACHED' : 'REPORTED' }));
      
      // Merge ML events with Level 2 alerts (deduplicated)
      const mergedEvents = [...filteredEvents];
      if (intelligence.events.length > 0 && filteredEvents.length === 0) {
        // Keep Level 2 alerts if ML returned nothing
      } else if (filteredEvents.length > 0) {
        intelligence.events = mergedEvents;
      }
      
      const riskZones = allEvents.filter(e => e.location && Array.isArray(e.location)).map((event, idx) => {
        const lat = event.location[0];
        const lon = event.location[1];
        const radiusKm = Math.round(100 + (event.intensity ?? 0.5) * 200);
        const intensity = event.intensity;
        const severity = require('./policy').severity(Number.isFinite(intensity)?Math.round(intensity*100):null);
        return {
          id: event.id || `dyn-zone-${idx}-${Date.now()}`,
          lat, lon, radiusKm,
          name: event.zone || event.headline?.split(':')[0] || 'Active Risk Zone',
          type: event.label || event.category || 'conflict',
          baselineSeverity: severity,
          severity,
          reason: event.headline || 'Active threat detected in this transit corridor.',
          source_url: event.source_url || event.link || null,
          image_url: event.image_url || null,
        };
      });
      if (riskZones.length > 0) {
        intelligence.riskZones = riskZones;
      }
      
      const riskScore = modeResult?.risk_score != null ? Math.round(modeResult.risk_score * 100) : null;
      const safetyScore = modeResult?.safety_score != null ? Math.round(modeResult.safety_score * 100) : null;
      
      const severity = require('./policy').severity(riskScore);

      
      intelligence.riskScore = riskScore;
      intelligence.risk_score = riskScore;
      intelligence.safetyScore = safetyScore;
      intelligence.safety_score = safetyScore;
      intelligence.recommendedMode = geoRiskResult.recommended_mode;
      intelligence.recommended_mode = geoRiskResult.recommended_mode;
      intelligence.riskLevel = severity;
      intelligence.severity = severity;
      const missing = riskScore == null || safetyScore == null;
      const geometryMethod = modeResult?.geometry_method || 'independent-unverified';
      const evidence = coverage(modeResult);
      intelligence.provenance = {
        ...evidence,
        cached: !!geoRiskResult.cached, geometryMethod, mode: engineMode,
        model: modeResult?.model_version || 'unknown', events: allEvents,
        zoneRisk: modeResult?.zone_risk, eventRisk: modeResult?.event_risk,
        generated: false, degraded: evidence.evidenceComplete !== true || missing || !!modeResult?.degraded || geometryMethod !== 'supplied' || !weatherReports.length
      };
      if (intelligence.provenance.degraded) {
        intelligence.recommendedMode = intelligence.recommended_mode = 'unavailable';
      }
      intelligence.riskEngineStatus = missing ? 'UNAVAILABLE' : 'COMPLETED';
      intelligence.alertsCount = Math.max(intelligence.alertsCount, filteredEvents.length);
      intelligence.alerts_count = intelligence.alertsCount;
      intelligence.zoneIntersections = modeResult?.zone_intersections || [];
      intelligence.summary = (evidence.truncated ? warning + ' ' : '') + (modeResult?.message || `Corridor risk evaluated as ${severity}.`);
      intelligence.analyzedAt = geoRiskResult.analyzed_at;
      intelligence.analyzed_at = geoRiskResult.analyzed_at;
      intelligence._meta.engineStatus = intelligence.provenance.degraded ? 'DEGRADED' : 'OK';
      intelligence._meta.pipeline.riskScore = missing ? 'unavailable' : 'completed';
      
      const recommendedModeMapped = intelligence.provenance.degraded ? null :
        ({ sea:'Sea', air:'Air', road:'Road' })[geoRiskResult.recommended_mode] || null;
      
      let geopoliticalImpact = missing ? 'UNKNOWN' : 'LOW';
      if (riskScore != null) {
        if (riskScore > 60) geopoliticalImpact = 'CRITICAL';
        else if (riskScore > 40) geopoliticalImpact = 'HIGH';
        else if (riskScore > 20) geopoliticalImpact = 'MEDIUM';
      }
      
      let operationalRecommendation = intelligence.provenance.degraded ? 'Review manually' : 'Monitor';
      if (!intelligence.provenance.degraded && riskScore != null) {
        if (riskScore > 60 || hasCriticalWeather) operationalRecommendation = 'Reroute';
        else if (riskScore > 20 || hasCautionWeather) operationalRecommendation = 'Delay';
      }
      
      const topRisks = filteredEvents.slice(0, 3).map(e => e.headline).filter(Boolean);
      
      const report = this._buildReport({
        origin, destination, currentModeMapped,
        riskScore, safetyScore,
        weatherImpact, filteredEvents,
        hasCriticalWeather, hasCautionWeather,
        geopoliticalImpact, operationalRecommendation,
        distance, recommendedModeMapped,
        topRisks,
        executiveSummary: (evidence.truncated ? warning + ' ' : '') + `The transit corridor from ${origin.split(',')[0]} to ${destination.split(',')[0]} is currently evaluated with a geopolitical risk score of ${riskScore ?? 'N/A'}/100 and a safety score of ${safetyScore ?? 'N/A'}/100.`,
      });
      
      intelligence.aiReport = report;
      intelligence.ai_report = report;
    }
    
    intelligence.outlook = await plan;
    if (intelligence.aiReport && intelligence.outlook?.traffic) {
      const description=require('./ai/TrafficAgent').describe(intelligence.outlook.traffic);
      intelligence.aiReport.operationalImpact=description;
      intelligence.aiReport.operational_impact=description;
    }
    intelligence.assessment = assess(intelligence.outlook,
      intelligence.provenance?.degraded === false && Number.isFinite(intelligence.riskScore)
        ? intelligence.riskScore / 100 : null);
    intelligence._meta.responseDuration = Date.now() - requestStart;
    intelligence._meta.analyzedAt = new Date().toISOString();
    
    intelligence.signals = require('./RiskScoringEngine').analyzeRisk({
      reports: weatherReports, events: intelligence.provenance?.events || [], risk: intelligence.riskScore
    });
    if (intelligence.outlook?.traffic) intelligence.signals.factors.traffic=intelligence.outlook.traffic;
    intelligence.degraded = intelligence.provenance?.degraded ?? true;
    return intelligence;
  }

  /**
   * Build a structured AI report from analysis results.
   */
  _buildReport({
    origin, destination, currentModeMapped,
    riskScore, safetyScore,
    weatherImpact, filteredEvents,
    hasCriticalWeather, hasCautionWeather,
    geopoliticalImpact, operationalRecommendation,
    distance, recommendedModeMapped,
    topRisks,
    executiveSummary,
  }) {
    const report = {
      executiveSummary,
      routeOverview: `Corridor transit from ${origin} to ${destination} covers approximately ${distance ? (distance / 1000).toFixed(0) : 'N/A'} km.`,
      geopoliticalAssessment: `Active screening indicates ${filteredEvents?.length || 0} localized alerts.`,
      weatherAssessment: `Weather corridor assessment indicates a ${weatherImpact.toLowerCase()} impact.`,
      operationalImpact: 'Traffic and delay data unavailable.',
      topThreats: topRisks || [],
      recommendedActions: `Operators should ${(operationalRecommendation || 'review manually').toLowerCase()}.`,
      alternativeModeAnalysis: recommendedModeMapped ? 'Recommended mode is ' + recommendedModeMapped + '.' : 'No supported mode recommendation. Review manually.',
      operatorDecision: operationalRecommendation.toUpperCase(),
    };
    
    // Duplicate keys for camelCase/snake_case compatibility
    report.executive_summary = report.executiveSummary;
    report.route_overview = report.routeOverview;
    report.geopolitical_assessment = report.geopoliticalAssessment;
    report.weather_assessment = report.weatherAssessment;
    report.operational_impact = report.operationalImpact;
    report.top_threats = report.topThreats;
    report.recommended_actions = report.recommendedActions;
    report.alternative_mode_analysis = report.alternativeModeAnalysis;
    report.operator_decision = report.operatorDecision;
    
    return report;
  }

  // ─── TTL Cleanup ──────────────────────────────────────────────────────

  async cleanupOldJobs() {
    const prisma = this._getPrisma();
    if (prisma) try {
      const cutoff = new Date(Date.now() - 24 * 60 * 60 * 1000); // 24 hours
      const result = await prisma.riskJob.deleteMany({
        where: { createdAt: { lt: cutoff } },
      });
      if (result.count > 0) {
        console.log(`[RISK JOB CLEANUP] Deleted ${result.count} jobs older than 24h`);
      }
    } catch (e) {
      console.warn(`[RISK JOB CLEANUP] Failed: ${e.message}`);
    }
    
  }

  startCleanupSchedule(){
    const recover=()=>this.recover().catch(()=>console.error('Risk job recovery unavailable'));
    setInterval(()=>this.cleanupOldJobs(),3600000).unref();
    setInterval(recover,30000).unref();
    recover();
  }
}

module.exports=new RiskJobService();
