/**
 * Routy Agentic Controller v3
 * Multi-turn conversation with structured state management and database persistence.
 * Offline-first support with deterministic fallbacks.
 */
const {parse} = require('../services/routy/intent');
const gateway = require('../services/routy/gateway');
const PortResolver = require('../services/PortResolver');
const AirportResolver = require('../services/AirportResolver');
const portResolver = new PortResolver();
const airportResolver = new AirportResolver();

const geocode = (query,mode) => gateway.shared('geocode',[query,mode],300000,()=>lookup(query,mode));
const lookup = async (query,mode) => {
    if (!query || typeof query!=='string' || query.length>300) return null;
    try {
        const resolver=mode==='ship'?portResolver:mode==='air'?airportResolver:null;
        if (resolver) {
            const candidates=await resolver.searchByName(query,5).catch(()=>[]);
            const key=query.toLowerCase().trim();
            const matches=candidates.filter(place=>{
                const name=place.name.toLowerCase().replace(/\s*\(.*?\)/g,'').trim();
                return name===key || (mode==='air' && name.split(' ').includes(key) && key.length>3)
                  || [place.iata,place.icao,place.unlocode].some(code=>code && code.toLowerCase().replace(/\s/g,'')===key);
            });
            if(matches.length===1) {
                const {lat,lon,name}=matches[0];
                return {lat,lon,display_name:name};
            }
        }
        const aiRouteController = require('./aiRouteController');
        const searchRequest = { query: { q: query, limit: 1 } };
        let results = null;
        const searchResponse = {
            json: (data) => {
                results = data;
                return searchResponse;
            }
        };
        await aiRouteController.searchLocation(searchRequest, searchResponse);
        const data = mode==='truck'
          ? results?.find(r=>!r._isPort && !r._isAirport) : results?.[0];
        if (data) {
            const lat = parseFloat(data.lat ?? data.latitude);
            const lon = parseFloat(data.lon ?? data.longitude ?? data.lng);
            if (!isNaN(lat) && !isNaN(lon)) return {
                lat,
                lon,
                display_name: data.display_name || query,
                type: data.type || data.class || null,
                address: data.address || {}
            };
        }
    } catch (err) {
        console.warn('[AGENT GEOCODE INTERNAL] Location search failed:', err.message);
    }
    return null;
};

exports.agentChat = async (req, res) => {
    const { message, state = {}, confirmedSource,confirmedDest } = req.body;
    if (typeof message!=='string'||!message.trim()||message.length>1500||!state||typeof state!=='object')
      return res.status(400).json({error:'Send a message of up to 1500 characters.'});
    for (const point of [confirmedSource,confirmedDest]) {
      if (point && (!(Math.abs(point.lat)<=90) || !(Math.abs(point.lon)<=180) || typeof point.display_name!=='string'))
        return res.status(400).json({error:'Invalid location'});
    }
    if (['origin','destination','cargo','date','time','priority','mode','currentStep']
        .some(k=>state[k]!=null && (typeof state[k]!=='string' || state[k].length>300)))
      return res.status(400).json({error:'Invalid shipment details'});
    const progress = res.locals.progress || (()=>{});
    progress('Reading your route');
    const { prisma } = require('../utils/dbConnector');
    const geoRiskService = require('../services/GeoRiskService');
    const aiRouteController = require('./aiRouteController');

    const ALLOWED_THREATS = [
      'conflict', 'sanctions', 'maritime', 'shipping', 'piracy', 'weather',
      'airspace_restriction', 'port_closure', 'border_disruption', 'infrastructure', 'instability', 'airspace'
    ];
    const isThreat = (event) => {
      if (!event || !event.label) return false;
      const label = event.label.toLowerCase().trim();
      return ALLOWED_THREATS.includes(label);
    };

    const userId = req.user?.id;
    let savedState = null;
    if (userId && !Object.keys(state).length) {
        try {
            savedState = await prisma.chatState.findUnique({
                where: { userId }
            });
        } catch (dbErr) {
            console.warn('[AGENT] Failed to load chatState from DB:', dbErr.message);
        }
    }

    const currentState = {
        origin:          state.origin          || savedState?.origin          || null,
        destination:     state.destination     || savedState?.destination     || null,
        mode:            state.mode            || savedState?.mode            || null,
        date:            state.date            || savedState?.date            || null,
        time:            state.time            || savedState?.time            || null,
        cargo:           state.cargo           || savedState?.cargo           || null,
        priority:        state.priority        || savedState?.priority        || null,
        confirmedSource: state.confirmedSource || savedState?.confirmedSource || null,
        confirmedDest:   state.confirmedDest   || savedState?.confirmedDest   || null,
        currentStep:     state.currentStep     || savedState?.currentStep     || 'mode'
    };

    const reply = text=>res.json({success:true,type:'CHAT',message:text,state:currentState});
    let cmd=message.trim();
    if (/^(?:how (?:fresh|old)|when|is|check|show).*\b(feed|worker|last import|news updated)\b/i.test(cmd)) {
      const {worker,status}=await geoRiskService.feed();
      return reply('Incident feed: '+status+'. Worker: '+worker.status+'. Last import: '+(worker.lastWrite||'unknown')+'.');
    }
    if (/^(?:show |list |what are (?:the )?)?(?:latest|recent|global) (?:events|incidents|news|alerts)\??$/i.test(cmd)) {
      const {events,status,worker}=await geoRiskService.feed();
      return reply('Incident feed: '+status+' · Worker: '+worker.status+'\n'+
        (events.slice(0,4).map(e=>[e.published_at,e.headline,e.source_url].join(' · ')).join('\n') || 'No reports available. Safety unknown.'));
    }
    if (/\b(?:my deliveries|my orders|my cargo|my loads|my consignments)\b/i.test(cmd)) cmd='my shipments';
    if (/\b(?:safest|least risky|which route|better route|best option)\b/i.test(cmd) && !/\bto\b/i.test(cmd)) cmd='compare routes';
    if (/^(?:how about|what about|and) (?:the )?(?:rain|storms?|wind|temperature)\b/i.test(cmd)) cmd='weather';
    if (/^(?:what|which|why|when|can|how|where|do|is|are)\b/i.test(cmd) &&
        !/\b(?:from|to|shipments?|weather|traffic|risk|compare|delay|news|waves?|incidents?|forecast|port|help|summary|route|red sea|what can you do)\b/i.test(cmd))
      cmd=await gateway.classify(userId,cmd)||cmd;
    if (/^(summary|show route|show details|what have you got|my route)\??$/i.test(cmd)) {
      const details=['origin','destination','mode','cargo','date','time','priority']
        .filter(k=>currentState[k]).map(k=>k+' · '+currentState[k]);
      return reply(details.join('\n')||'No route yet. Try “Mumbai to Dubai by sea”.');
    }
    if (/^(hi|hello|hey|help|thanks|thank you|what can you do)[!.? ]*$/i.test(cmd))
      return reply('I can plan a route, check your shipments and look up reports. Try “Mumbai to Dubai by sea”, “latest news” or “check worker”.');
    const routeCommand=/\bfrom .+ to .+/i.test(cmd) && !/\b(risk|weather|news|incident|forecast|compare)\b/i.test(cmd);
    const responseText = !routeCommand && await require('../services/intelligence/assessment').answer(
      cmd, userId, prisma, req.body.jobIds, require('../services/RiskJobService'));
    if (responseText) {
      if (/^(explain|why|summarize|recommend)\b/i.test(cmd) && responseText.includes('Combined exposure:')) {
        progress('Checking the assessment');
        return reply(await gateway.explain(userId,cmd,responseText));
      }
      return reply(responseText);
    }

    // Reset flow check
    if (message && ['reset', 'clear', 'clear chat', 'start over', 'new shipment', 'restart'].includes(message.toLowerCase().trim())) {
        const clearedState = {
            mode: null,
            origin: null,
            destination: null,
            cargo: null,
            date: null,
            time: null,
            priority: null,
            confirmedSource: null,
            confirmedDest: null,
            currentStep: 'mode'
        };
        if (userId) {
            await prisma.chatState.upsert({
                where: { userId },
                update: { ...clearedState, history: [], messages: [] },
                create: { userId, ...clearedState, history: [], messages: [] }
            });
        }
        return res.json({
            success: true,
            type: 'ASK',
            message: 'Conversation restarted. Which mode of transport do you want to use? (Road, Sea, or Air)',
            state: clearedState
        });
    }

    const confirmed=/^(confirm|confirmed|save|save shipment|yes)$/i.test(cmd);
    if (confirmed && currentState.currentStep==='completed' && !confirmedSource)
      return reply('This route was already calculated. Change a detail or type reset to plan another shipment.');
    if (!confirmed) {
      if (/^(who|why|what|where|how|can|is|do|when)\b|\?$/i.test(cmd) && !/\bfrom .+ to /i.test(cmd))
        return reply('I can plan a route, check saved shipments or explain an analyzed route. Which would you like?');
      const pick=req.body.selectedPlace;
      const slot=!currentState.origin?'origin':!currentState.destination?'destination':null;
      const selected=slot && pick && pick.display_name===cmd && cmd.length<=300 &&
        Number.isFinite(pick.lat) && Math.abs(pick.lat)<=90 && Number.isFinite(pick.lon) && Math.abs(pick.lon)<=180;
      const fields=selected?{[slot]:cmd}:parse(cmd,currentState);
      if (!Object.keys(fields).length && cmd!==state.date && cmd!==state.time)
        return reply('Try “from Mumbai”, “to Dubai”, or “by sea”. Type reset to start over.');
      if (currentState.currentStep==='completed' && fields.origin && fields.destination)
        Object.assign(currentState,{date:null,time:null,cargo:null,priority:null});
      const changedMode=fields.mode && fields.mode!==currentState.mode;
      if (fields.origin||changedMode) currentState.confirmedSource=null;
      if (fields.destination||changedMode) currentState.confirmedDest=null;
      if (selected && currentState.mode==='road')
        currentState[slot==='origin'?'confirmedSource':'confirmedDest']={display_name:cmd,lat:pick.lat,lon:pick.lon};
      Object.assign(currentState,fields);
    }

    // Set next step
    if (!currentState.mode) currentState.currentStep = 'mode';
    else if (!currentState.origin) currentState.currentStep = 'origin';
    else if (!currentState.destination) currentState.currentStep = 'destination';
    else currentState.currentStep = 'confirm';

    // REQUIRED check
    const REQUIRED = ['mode', 'origin', 'destination'];
    const allRequiredFilled = REQUIRED.every(f => currentState[f]);

    // Save state helper
    const saveState = async (stateObj) => {
        // Streaming clients persist the final message and state together.
        if (res.locals.progress) return;
        if (userId) {
            try {
                await prisma.chatState.upsert({
                    where: { userId },
                    update: {
                        mode: stateObj.mode || null,
                        origin: stateObj.origin || null,
                        destination: stateObj.destination || null,
                        cargo: stateObj.cargo || null,
                        date: stateObj.date || null,
                        time: stateObj.time || null,
                        priority: stateObj.priority || null,
                        confirmedSource: stateObj.confirmedSource || null,
                        confirmedDest: stateObj.confirmedDest || null,
                        currentStep: stateObj.currentStep || null,

                    },
                    create: {
                        userId,
                        mode: stateObj.mode || null,
                        origin: stateObj.origin || null,
                        destination: stateObj.destination || null,
                        cargo: stateObj.cargo || null,
                        date: stateObj.date || null,
                        time: stateObj.time || null,
                        priority: stateObj.priority || null,
                        confirmedSource: stateObj.confirmedSource || null,
                        confirmedDest: stateObj.confirmedDest || null,
                        currentStep: stateObj.currentStep || 'mode',
                        history: [],
                        messages: []
                    }
                });
            } catch (dbErr) {
                console.warn('[AGENT] Failed to save chatState:', dbErr.message);
            }
        }
    };

    if (allRequiredFilled) {
        if (!confirmed) {
            await saveState(currentState);
            const summary=[currentState.origin+' → '+currentState.destination,currentState.mode,
              currentState.date,currentState.time,currentState.cargo,currentState.priority].filter(Boolean);
            return reply(summary.join(' · ')+'\nType “confirm” to calculate and save, or change a detail.');
        }
        progress('Resolving locations');
        const originQuery = currentState.origin;
        const destQuery = currentState.destination;
        const mode = currentState.mode === 'sea' ? 'ship' : currentState.mode === 'road' ? 'truck' : currentState.mode;
        const cargo = currentState.cargo || 'General Cargo';
        const priority = currentState.priority || 'standard';
        const date = currentState.date || 'ASAP';
        const time = currentState.time || '12:00';

        console.log(`[AGENT RUNNING CREATE] Locations: ${originQuery} -> ${destQuery} (${mode})`);

        const roadPoint=(point,name)=>mode==='truck' && point?.display_name===name &&
          Number.isFinite(point.lat) && Math.abs(point.lat)<=90 && Number.isFinite(point.lon) && Math.abs(point.lon)<=180 ? point : null;
        // Geocode locations
        const [startGeo, endGeo] = await Promise.all([
            confirmedSource || roadPoint(currentState.confirmedSource,originQuery) || geocode(originQuery,mode),
            confirmedDest || roadPoint(currentState.confirmedDest,destQuery) || geocode(destQuery,mode)
        ]);

        if (!startGeo || !endGeo) {
            const missing = !startGeo ? originQuery : destQuery;
            const failedField = !startGeo ? 'origin' : 'destination';
            const updatedState = {
                ...currentState,
                [failedField]: null,
                currentStep: failedField
            };
            await saveState(updatedState);
            return res.json({
                success: true,
                type: 'CLARIFY',
                message: `I couldn't locate "${missing}" on the map. Please provide a more specific city or port name.`,
                state: updatedState,
                clarifyField: failedField,
                options: []
            });
        }

        // Helper: Haversine distance in km
        const getHaversineKm = (lat1, lon1, lat2, lon2) => {
            const dLat = (lat2 - lat1) * (Math.PI / 180);
            const dLon = (lon2 - lon1) * (Math.PI / 180);
            const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * Math.sin(dLon / 2) ** 2;
            return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
        };

        const autoSnapThreshold = 50;

        // Resolve source Port/Airport
        let sourceOptions = [];
        let finalStart = confirmedSource;
        if (!finalStart) {
            if (mode === 'ship') {
                await portResolver.ensureDataset();
                if (startGeo.type === 'country') {
                    const countryCode = (startGeo.address?.country_code || '').toUpperCase();
                    sourceOptions = portResolver.ports.filter(p => p.countryCode === countryCode).slice(0, 10);
                } else {
                    const nearest = await portResolver.findNearest(startGeo.lat, startGeo.lon);
                    if (nearest && nearest.port && nearest.distanceKm <= autoSnapThreshold) {
                        finalStart = {
                            lat: nearest.port.lat,
                            lon: nearest.port.lon,
                            display_name: `${nearest.port.name} Port, ${nearest.port.countryCode || ''}`
                        };
                    } else {
                        const res = await portResolver.resolve({ lat: startGeo.lat, lon: startGeo.lon, name: originQuery });
                        sourceOptions = res.matches && res.matches.length > 0 ? res.matches : (res.nearestPort ? [res.nearestPort] : []);
                    }
                }
            } else if (mode === 'air') {
                await airportResolver.ensureDataset();
                if (startGeo.type === 'country') {
                    const countryCode = (startGeo.address?.country_code || '').toUpperCase();
                    sourceOptions = airportResolver.airports.filter(a => a.country === countryCode).slice(0, 10);
                } else {
                    const nearest = await airportResolver.findNearest(startGeo.lat, startGeo.lon);
                    if (nearest && nearest.airport && nearest.distanceKm <= autoSnapThreshold) {
                        const code = nearest.airport.iata || nearest.airport.icao || '';
                        finalStart = {
                            lat: nearest.airport.lat,
                            lon: nearest.airport.lon,
                            display_name: `${nearest.airport.name}${code ? ` (${code})` : ''}, ${nearest.airport.country || ''}`
                        };
                    } else {
                        const res = await airportResolver.resolve({ lat: startGeo.lat, lon: startGeo.lon, name: originQuery });
                        sourceOptions = res.matches && res.matches.length > 0 ? res.matches : (res.nearestAirport ? [res.nearestAirport] : []);
                    }
                }
            } else {
                finalStart = startGeo;
            }
        }

        // Resolve destination Port/Airport
        let destOptions = [];
        let finalEnd = confirmedDest;
        if (!finalEnd) {
            if (mode === 'ship') {
                await portResolver.ensureDataset();
                if (endGeo.type === 'country') {
                    const countryCode = (endGeo.address?.country_code || '').toUpperCase();
                    destOptions = portResolver.ports.filter(p => p.countryCode === countryCode).slice(0, 10);
                } else {
                    const nearest = await portResolver.findNearest(endGeo.lat, endGeo.lon);
                    if (nearest && nearest.port && nearest.distanceKm <= autoSnapThreshold) {
                        finalEnd = {
                            lat: nearest.port.lat,
                            lon: nearest.port.lon,
                            display_name: `${nearest.port.name} Port, ${nearest.port.countryCode || ''}`
                        };
                    } else {
                        const res = await portResolver.resolve({ lat: endGeo.lat, lon: endGeo.lon, name: destQuery });
                        destOptions = res.matches && res.matches.length > 0 ? res.matches : (res.nearestPort ? [res.nearestPort] : []);
                    }
                }
            } else if (mode === 'air') {
                await airportResolver.ensureDataset();
                if (endGeo.type === 'country') {
                    const countryCode = (endGeo.address?.country_code || '').toUpperCase();
                    destOptions = airportResolver.airports.filter(a => a.country === countryCode).slice(0, 10);
                } else {
                    const nearest = await airportResolver.findNearest(endGeo.lat, endGeo.lon);
                    if (nearest && nearest.airport && nearest.distanceKm <= autoSnapThreshold) {
                        const code = nearest.airport.iata || nearest.airport.icao || '';
                        finalEnd = {
                            lat: nearest.airport.lat,
                            lon: nearest.airport.lon,
                            display_name: `${nearest.airport.name}${code ? ` (${code})` : ''}, ${nearest.airport.country || ''}`
                        };
                    } else {
                        const res = await airportResolver.resolve({ lat: endGeo.lat, lon: endGeo.lon, name: destQuery });
                        destOptions = res.matches && res.matches.length > 0 ? res.matches : (res.nearestAirport ? [res.nearestAirport] : []);
                    }
                }
            } else {
                finalEnd = endGeo;
            }
        }

        if (!finalStart || !finalEnd) {
            const noun = mode === 'ship' ? 'seaport' : 'airport';
            const updatedState = { ...currentState, confirmedSource: finalStart, confirmedDest: finalEnd };
            await saveState(updatedState);

            const optionsFor = (fixed, options, point) => {
                if(fixed) return [{...fixed,name:fixed.display_name,fixed:true}];
                return options.map(p=>{
                    const country=p.countryCode||p.country||'';
                    const code=p.iata||p.icao||'';
                    const label=p.name+(code?' ('+code+')':'');
                    return {
                        name:p.name, lat:p.lat, lon:p.lon, country, city:p.city, iata:code,
                        display_name:[label,country].filter(Boolean).join(', '),
                        distKm:point.type==='country'?null:Math.round(getHaversineKm(point.lat,point.lon,p.lat,p.lon))
                    };
                }).sort((a,b)=>a.distKm-b.distKm);
            };
            if ((!finalStart && !sourceOptions.length)||(!finalEnd && !destOptions.length))
                return reply('No matching '+noun+'. Enter a more specific origin or destination.');

            return res.json({
                success: true,
                type: 'RESOLVE',
                message: `Please confirm the exact ${noun} locations for this route.`,
                state: updatedState,
                mode: mode === 'ship' ? 'sea' : mode,
                originName:    originQuery,
                destName:      destQuery,
                originOptions: optionsFor(finalStart,sourceOptions,startGeo),
                destOptions:   optionsFor(finalEnd,destOptions,endGeo),
            });
        }

        progress('Calculating route and risk');
        let routes = [];
        try {
            routes = await aiRouteController.computeRouteInternal(
                finalStart.lat, finalStart.lon,
                finalEnd.lat, finalEnd.lon,
                mode, originQuery, destQuery
            );
        } catch (routeErr) {
            console.error('[AGENT ROUTE ENGINE FAILED]:', routeErr.message);
            const updatedState = { ...currentState, mode: null, currentStep: 'mode' };
            await saveState(updatedState);
            return res.json({
                success: true,
                type: 'CHAT',
                message: `I failed to compute a ${mode} corridor between those coordinates. Let's try selecting another mode.`,
                state: updatedState
            });
        }

        const route = routes[0];
        if (!route) {
            const updatedState = { ...currentState, mode: null, currentStep: 'mode' };
            await saveState(updatedState);
            return res.json({
                success: true,
                type: 'CHAT',
                message: `No active paths returned by the routing engine. Let's try another transit mode.`,
                state: updatedState
            });
        }

        progress('Checking weather and geopolitical evidence');
        let geoRiskResult = null;
        let weatherReports = [];
        try {
            const [riskRes, weatherRes] = await Promise.all([
                geoRiskService.analyzeRoute(finalStart.display_name, finalEnd.display_name, mode, 150, 0.2, route.geometry.coordinates || route.geometry).catch(() => null),
                aiRouteController.getWeatherAlongRoute(route.geometry.coordinates || route.geometry, mode).catch(()=>[])
            ]);
            geoRiskResult = riskRes;
            weatherReports = weatherRes;
        } catch (analysisErr) {
            console.warn('[AGENT ROUTING ANALYSIS FAILED]:', analysisErr.message);
        }

        const MODE_MAP = { ship: 'sea', air: 'air', truck: 'road' };
        const engineMode = MODE_MAP[mode] || 'road';
        const modeResult = geoRiskResult?.modes?.[engineMode];
        const riskScore = geoRiskResult && modeResult?.risk_score != null ? Math.round(modeResult.risk_score * 100) : null;
        const safetyScore = geoRiskResult && modeResult?.safety_score != null ? Math.round(modeResult.safety_score * 100) : null;

        let weatherImpact = weatherReports.length ? 'LOW' : 'UNKNOWN';
        const hasCriticalWeather = weatherReports.some(w => w.severity === 'CRITICAL');
        const hasCautionWeather = weatherReports.some(w => w.severity === 'CAUTION');
        if (hasCriticalWeather) weatherImpact = 'HIGH';
        else if (hasCautionWeather) weatherImpact = 'MEDIUM';

        const threats=(modeResult?.events||[]).filter(isThreat).map(e=>e.headline).filter(Boolean).slice(0,5);
        const riskAssessment=riskScore==null ? 'Geographic risk unassessed.' : 'Geographic risk '+riskScore+'/100.';
        const aiReport = {
            weatherImpact,
            geopoliticalImpact: riskScore==null?'UNKNOWN':riskScore>=65?'HIGH':riskScore>=35?'MEDIUM':'LOW',
            affectedRegions: weatherReports.map(w=>w.place?.split(',')[0]).filter(Boolean).slice(0,3),
            threats,
            alternativeModes: [],
            recommendedAction: hasCriticalWeather||riskScore>=65?'Review alternatives':
              hasCautionWeather||riskScore>=35?'Review alerts':'Review evidence',
            confidenceScore:null,
            riskAssessment,
            executiveSummary: riskAssessment+' Weather impact: '+weatherImpact.toLowerCase()+'.'
        };

        aiReport.provenance = {
            generated: aiReport.generated === true, cached: !!geoRiskResult?.cached,
            model: modeResult?.model_version, geometryMethod: modeResult?.geometry_method || 'independent-unverified',
            degraded: riskScore == null || !weatherReports.length || !!modeResult?.degraded,
            events: modeResult?.events || []
        };
        // Route duplication check using routeHash
        const crypto = require('crypto');
        let routeHash = null;
        if (route.geometry) {
            const coords = route.geometry.coordinates || route.geometry;
            if (Array.isArray(coords)) {
                const cleanCoords = coords.map(p => [
                    parseFloat(p[0]).toFixed(5),
                    parseFloat(p[1]).toFixed(5)
                ]);
                const serialized = JSON.stringify(cleanCoords);
                routeHash = crypto.createHash('sha256').update(serialized).digest('hex');
            }
        }

        let shipment;
        if (routeHash) {
            try {
                const existing = await prisma.shipment.findFirst({
                    where: { routeHash, userId }
                });
                if (existing) {
                    console.log(`[agentChat] Duplicate shipment found: ${routeHash} for user ${userId}. Bypassing creation.`);
                    shipment = existing;
                }
            } catch (dbErr) {
                console.warn('[AGENT] Failed to query existing shipments:', dbErr.message);
            }
        }

        if (!shipment) {
            try {
                shipment = await prisma.shipment.create({
                    data: {
                        userId,
                        origin: finalStart.display_name,
                        destination: finalEnd.display_name,
                        mode: mode === 'ship' ? 'sea' : mode === 'truck' ? 'road' : mode,
                        distance: parseFloat(route.distance) || 0,
                        eta: parseFloat(route.duration) || 0,
                        riskScore: riskScore != null ? parseFloat(riskScore) : null,
                        safetyScore: safetyScore != null ? parseFloat(safetyScore) : null,
                        routeGeometry: route.geometry,
                        routeHash,
                        cargo,
                        priority,
                        date,
                        time,
                        weatherSummary: weatherImpact,
                        riskSummary: riskScore==null?'Risk unavailable':'Geographic risk '+riskScore+'/100',
                        aiReport: JSON.stringify(aiReport),
                        newsAlerts: geoRiskResult ? (geoRiskResult.modes?.[engineMode]?.events || null) : null,
                        status: 'active'
                    }
                });
            } catch (dbErr) {
                console.error('[AGENT] Failed to create shipment record in DB:', dbErr.message);
            }
        }

        const completedState = {
            ...currentState,
            origin: finalStart.display_name,
            destination: finalEnd.display_name,
            mode: mode === 'ship' ? 'sea' : mode === 'truck' ? 'road' : mode,
            cargo,
            priority,
            date,
            time,
            confirmedSource: finalStart,
            confirmedDest: finalEnd,
            currentStep: 'completed'
        };

        await saveState(completedState);

        const modeLabel = { ship: 'maritime', air: 'air freight', truck: 'road' }[mode] || mode;

        return res.json({
            success: true,
            type: 'COMPLETE',
            message: 'Calculated the '+modeLabel+' route from '+originQuery+' to '+destQuery+
                (shipment?.id ? '. Shipment saved.' : '. Could not save this shipment.')+' '+aiReport.executiveSummary,
            state: completedState,
            source: finalStart,
            destination: finalEnd,
            shipment,
            routes
        });
    }

    // If not complete, ask for next parameter
    await saveState(currentState);

    const ASK_MESSAGES = {
        mode:        'Which transport mode — Sea, Air, or Road?',
        origin:      'Where would you like to ship from?',
        destination: 'And where is it going to?',
    };

    const nextField = REQUIRED.find(f => !currentState[f]);
    const responseMsg = nextField ? ASK_MESSAGES[nextField] : 'Almost done! Let me calculate your route.';

    return res.json({
        success: true,
        type: 'ASK',
        message: responseMsg,
        state: currentState
    });
};

// Expose state methods
exports.getAgentState = async (req, res) => {
    try {
        const { prisma } = require('../utils/dbConnector');
        const userId = req.user.id;
        const chatState = await prisma.chatState.findUnique({
            where: { userId }
        });
        if (!chatState) {
            return res.json({
                success: true,
                state: {
                    mode: null,
                    origin: null,
                    destination: null,
                    cargo: null,
                    date: null,
                    time: null,
                    priority: null,
                    confirmedSource: null,
                    confirmedDest: null,
                    currentStep: 'mode',
                    history: [],
                    messages: []
                }
            });
        }
        const state = {
            mode: chatState.mode,
            origin: chatState.origin,
            destination: chatState.destination,
            cargo: chatState.cargo,
            date: chatState.date,
            time: chatState.time,
            priority: chatState.priority,
            confirmedSource: chatState.confirmedSource,
            confirmedDest: chatState.confirmedDest,
            currentStep: chatState.currentStep || 'mode',
            history: chatState.history || [],
            messages: chatState.messages || []
        };
        return res.json({ success: true, state });
    } catch (err) {
        console.error('[AGENT] getAgentState error:', err.message);
        return res.status(500).json({ success: false, error: 'Failed to retrieve agent state' });
    }
};

exports.saveAgentState = async (req, res) => {
    try {
        const { prisma } = require('../utils/dbConnector');
        const userId = req.user.id;
        const { state } = req.body;
        if (!state) return res.status(400).json({ success: false, error: 'Missing state' });

        const chatState = await prisma.chatState.upsert({
            where: { userId },
            update: {
                mode: state.mode || null,
                origin: state.origin || null,
                destination: state.destination || null,
                cargo: state.cargo || null,
                date: state.date || null,
                time: state.time || null,
                priority: state.priority || null,
                confirmedSource: state.confirmedSource || null,
                confirmedDest: state.confirmedDest || null,
                currentStep: state.currentStep || null,
                history: Array.isArray(state.history) ? state.history.slice(-16) : [],
                messages: Array.isArray(state.messages) ? state.messages.slice(-50) : []
            },
            create: {
                userId,
                mode: state.mode || null,
                origin: state.origin || null,
                destination: state.destination || null,
                cargo: state.cargo || null,
                date: state.date || null,
                time: state.time || null,
                priority: state.priority || null,
                confirmedSource: state.confirmedSource || null,
                confirmedDest: state.confirmedDest || null,
                currentStep: state.currentStep || 'mode',
                history: Array.isArray(state.history) ? state.history.slice(-16) : [],
                messages: Array.isArray(state.messages) ? state.messages.slice(-50) : []
            }
        });
        return res.json({ success: true, updatedAt:chatState.updatedAt });
    } catch (err) {
        console.error('[AGENT] saveAgentState error:', err.message);
        return res.status(500).json({ success: false, error: 'Failed to save agent state' });
    }
};

// ── LEGACY SINGLE-TURN INTENT ─────────────────────────────────────────────────
exports.processAIIntent = async (req, res) => {
    const { command } = req.body;
    if (!command) return res.status(400).json({ error: 'Missing command' });

    if (typeof command!=='string'||command.length>1500) return res.status(400).json({error:'Invalid command'});
    const intent = parse(command);
    try {
        if (intent.origin && intent.destination) {
            const [start, end] = await Promise.all([geocode(intent.origin), geocode(intent.destination)]);
            if (!start || !end) {
                return res.json({ success: true, type: 'CHAT', reply: `Couldn't locate "${!start ? intent.origin : intent.destination}". Try a specific port name.` });
            }
            return res.json({ success: true, type: 'MISSION', source: start, destination: end, analysis: { voice_text: `Calculating route from ${intent.origin} to ${intent.destination}.` } });
        }

        res.json({ success: true, type: 'CHAT', reply: 'Try “Mumbai to Rotterdam by sea”.' });
    } catch (err) {
        console.error('[ROUTY ERROR]:', err.message);
        res.json({ success: true, type: 'CHAT', reply: 'Try: "Route from Mumbai to Rotterdam".' });
    }
};
