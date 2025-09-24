/* App: Travel & Speed Tracker */
(function(){
  const statusEl = document.getElementById('statusText');
  const speedEl = document.getElementById('speedText');
  const modeEl = document.getElementById('modeText');
  const sourceInput = document.getElementById('sourceInput');
  const destInput = document.getElementById('destinationInput');
  const sourceSug = document.getElementById('sourceSuggestions');
  const destSug = document.getElementById('destinationSuggestions');
  const routeBtn = document.getElementById('routeBtn');
  const clearBtn = document.getElementById('clearBtn');
  const useCurrentBtn = document.getElementById('useCurrentBtn');
  const startTripBtn = document.getElementById('startTripBtn');
  const stopTripBtn = document.getElementById('stopTripBtn');
  const tripSummaryEl = document.getElementById('tripSummary');
  // Weather elements
  let weatherEl = document.getElementById('weatherText');
  if(!weatherEl){
    const el = document.createElement('div');
    el.id = 'weatherText';
    el.textContent = '';
    const header = document.querySelector('.status-row');
    if(header){ header.appendChild(el); }
    weatherEl = el;
  }

  const state = {
    map: null,
    userMarker: null,
    sourceMarker: null,
    destMarker: null,
    routeLayer: null,
    lastPosition: null,
    watchId: null,
    speedWindow: [],
    lastMode: '—',
    trip: {
      active: false,
      startedAt: null,
      lastLatLng: null,
      meters: 0,
    }
  };

  function setStatus(text){ statusEl.textContent = text; }
  function setSpeed(ms){
    if(ms == null || Number.isNaN(ms)){
      speedEl.textContent = 'Speed: —';
      return;
    }
    const kmh = ms * 3.6;
    speedEl.textContent = `Speed: ${kmh.toFixed(1)} km/h`;
  }

  function classifyMode(avgMs){
    const kmh = avgMs * 3.6;
    // Simple thresholds; adjust as needed
    if(kmh < 2) return 'stationary';
    if(kmh < 8) return 'walking';
    if(kmh < 20) return 'running/cycling';
    if(kmh < 45) return 'cycling/slow vehicle';
    if(kmh < 90) return 'urban driving';
    return 'highway driving';
  }

  function updateMode(ms){
    if(ms == null || Number.isNaN(ms)){
      modeEl.textContent = 'Mode: —';
      state.speedWindow = [];
      state.lastMode = '—';
      return;
    }
    // Rolling window (last 8 samples ~ few seconds depending on GPS updates)
    const MAX = 8;
    state.speedWindow.push(ms);
    if(state.speedWindow.length > MAX) state.speedWindow.shift();
    const avg = state.speedWindow.reduce((a,b)=>a+b,0)/state.speedWindow.length;
    const mode = classifyMode(avg);
    if(mode !== state.lastMode){
      state.lastMode = mode;
      modeEl.textContent = `Mode: ${mode}`;
    }
  }

  function initMap(){
    state.map = L.map('map');
    const tiles = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
    }).addTo(state.map);
    state.map.setView([20, 0], 2);
  }

  function lazyDebounce(fn, delay){
    let t; return (...args)=>{ clearTimeout(t); t=setTimeout(()=>fn(...args), delay); };
  }

  async function reverseGeocode(lat, lon){
    const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lon}`;
    const res = await fetch(url, { headers: { 'Accept': 'application/json' } });
    if(!res.ok) throw new Error('Reverse geocoding failed');
    return res.json();
  }

  async function geocode(q){
    const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&q=${encodeURIComponent(q)}&addressdetails=1&limit=5`;
    const res = await fetch(url, { headers: { 'Accept': 'application/json' } });
    if(!res.ok) throw new Error('Geocoding failed');
    return res.json();
  }

  async function route(from, to){
    const url = `https://router.project-osrm.org/route/v1/driving/${from[1]},${from[0]};${to[1]},${to[0]}?overview=full&geometries=geojson&alternatives=false&steps=false`;
    const res = await fetch(url);
    if(!res.ok) throw new Error('Routing failed');
    const data = await res.json();
    if(!data.routes || data.routes.length===0) throw new Error('No route found');
    return data.routes[0];
  }

  function placeOrMoveMarker(current, latlng, options){
    if(current){ current.setLatLng(latlng); return current; }
    return L.marker(latlng, options).addTo(state.map);
  }

  function clearRoute(){
    if(state.routeLayer){ state.map.removeLayer(state.routeLayer); state.routeLayer = null; }
  }

  function clearMarkers(){
    if(state.sourceMarker){ state.map.removeLayer(state.sourceMarker); state.sourceMarker = null; }
    if(state.destMarker){ state.map.removeLayer(state.destMarker); state.destMarker = null; }
  }

  function renderSuggestions(listEl, results){
    listEl.innerHTML = '';
    for(const item of results){
      const li = document.createElement('li');
      li.textContent = item.display_name;
      li.addEventListener('click', ()=>{
        listEl.innerHTML = '';
        if(listEl === sourceSug){
          sourceInput.value = item.display_name;
          setSource([parseFloat(item.lat), parseFloat(item.lon)]);
        } else {
          destInput.value = item.display_name;
          setDestination([parseFloat(item.lat), parseFloat(item.lon)]);
        }
      });
      listEl.appendChild(li);
    }
  }

  async function setSource(latlng){
    clearRoute();
    state.sourceMarker = placeOrMoveMarker(state.sourceMarker, latlng, { draggable: true });
    state.sourceMarker.on('dragend', async (e)=>{
      const { lat, lng } = e.target.getLatLng();
      try{
        const r = await reverseGeocode(lat, lng);
        sourceInput.value = r.display_name || `${lat.toFixed(5)}, ${lng.toFixed(5)}`;
      }catch{}
    });
    fitMapToPoints();
  }

  async function setDestination(latlng){
    clearRoute();
    state.destMarker = placeOrMoveMarker(state.destMarker, latlng, { draggable: true });
    state.destMarker.on('dragend', async (e)=>{
      const { lat, lng } = e.target.getLatLng();
      try{
        const r = await reverseGeocode(lat, lng);
        destInput.value = r.display_name || `${lat.toFixed(5)}, ${lng.toFixed(5)}`;
      }catch{}
    });
    fitMapToPoints();
  }

  function fitMapToPoints(){
    const pts = [];
    if(state.userMarker) pts.push(state.userMarker.getLatLng());
    if(state.sourceMarker) pts.push(state.sourceMarker.getLatLng());
    if(state.destMarker) pts.push(state.destMarker.getLatLng());
    if(pts.length){
      const group = L.featureGroup(pts.map(p=>L.marker(p)));
      state.map.fitBounds(group.getBounds().pad(0.3));
    }
  }

  function startGeolocation(){
    if(!navigator.geolocation){ setStatus('Geolocation not supported'); return; }
    setStatus('Requesting location permission…');
    state.watchId = navigator.geolocation.watchPosition(onPosition, onGeoError, {
      enableHighAccuracy: true,
      maximumAge: 1000,
      timeout: 20000
    });
  }

  function onGeoError(err){
    setStatus(`Location error: ${err.message}`);
  }

  function onPosition(pos){
    const { latitude, longitude, speed, accuracy } = pos.coords;
    setStatus(`Location ✓ (±${Math.round(accuracy)} m)`);
    setSpeed(speed);
    updateMode(speed);
    const latlng = [latitude, longitude];
    state.lastPosition = { lat: latitude, lon: longitude, ts: pos.timestamp, speedMs: speed };
    state.userMarker = placeOrMoveMarker(state.userMarker, latlng, { title: 'You' });
    if(!state.map._loaded || state.map.getZoom() < 13){
      state.map.setView(latlng, 15);
    }

    // Lazy-load weather once per minute
    maybeFetchWeather(latitude, longitude);

    // Trip accumulation
    if(state.trip.active){
      if(state.trip.lastLatLng){
        const a = L.latLng(state.trip.lastLatLng[0], state.trip.lastLatLng[1]);
        const b = L.latLng(latlng[0], latlng[1]);
        const d = a.distanceTo(b); // meters
        // Ignore GPS noise when stationary
        if(d > 2) state.trip.meters += d;
      }
      state.trip.lastLatLng = latlng;
      renderTripSummary();
    }
  }

  function renderTripSummary(){
    if(!state.trip.active){
      if(state.trip.startedAt){
        const dur = Math.round((Date.now() - state.trip.startedAt)/1000);
        const km = (state.trip.meters/1000).toFixed(2);
        tripSummaryEl.textContent = `Last trip: ${km} km • ${formatDuration(dur)}`;
      } else {
        tripSummaryEl.textContent = '';
      }
      return;
    }
    const dur = Math.round((Date.now() - state.trip.startedAt)/1000);
    const km = (state.trip.meters/1000).toFixed(2);
    tripSummaryEl.textContent = `Trip: ${km} km • ${formatDuration(dur)}`;
  }

  function formatDuration(s){
    const h = Math.floor(s/3600); s -= h*3600;
    const m = Math.floor(s/60); s -= m*60;
    const parts = [];
    if(h) parts.push(`${h}h`);
    if(m || h) parts.push(`${m}m`);
    parts.push(`${s}s`);
    return parts.join(' ');
  }

  async function computeRoute(){
    try{
      let from;
      if(state.sourceMarker){
        const s = state.sourceMarker.getLatLng();
        from = [s.lat, s.lng];
      } else if(state.lastPosition){
        from = [state.lastPosition.lat, state.lastPosition.lon];
      } else {
        setStatus('Set a source or allow location');
        return;
      }

      if(!state.destMarker){ setStatus('Please set a destination'); return; }
      const d = state.destMarker.getLatLng();
      const to = [d.lat, d.lng];
      setStatus('Routing…');
      const r = await route(from, to);
      clearRoute();
      state.routeLayer = L.geoJSON(r.geometry, { style: { color: '#60a5fa', weight: 5 } }).addTo(state.map);
      const durationMin = (r.duration/60).toFixed(0);
      const distanceKm = (r.distance/1000).toFixed(1);
      setStatus(`Route: ${distanceKm} km • ~${durationMin} min`);
      const bounds = L.geoJSON(r.geometry).getBounds();
      state.map.fitBounds(bounds.pad(0.2));
    }catch(e){
      setStatus(e.message || 'Routing failed');
    }
  }

  const onSourceInput = lazyDebounce(async ()=>{
    const q = sourceInput.value.trim();
    if(!q){ sourceSug.innerHTML = ''; return; }
    try{ renderSuggestions(sourceSug, await geocode(q)); }catch{ sourceSug.innerHTML=''; }
  }, 350);

  const onDestInput = lazyDebounce(async ()=>{
    const q = destInput.value.trim();
    if(!q){ destSug.innerHTML = ''; return; }
    try{ renderSuggestions(destSug, await geocode(q)); }catch{ destSug.innerHTML=''; }
  }, 350);

  function wireEvents(){
    sourceInput.addEventListener('input', onSourceInput);
    destInput.addEventListener('input', onDestInput);
    routeBtn.addEventListener('click', computeRoute);
    clearBtn.addEventListener('click', ()=>{
      sourceInput.value=''; destInput.value='';
      sourceSug.innerHTML=''; destSug.innerHTML='';
      clearRoute();
      clearMarkers();
    });
    startTripBtn.addEventListener('click', ()=>{
      state.trip.active = true;
      state.trip.startedAt = Date.now();
      state.trip.meters = 0;
      state.trip.lastLatLng = state.lastPosition ? [state.lastPosition.lat, state.lastPosition.lon] : null;
      startTripBtn.disabled = true;
      stopTripBtn.disabled = false;
      renderTripSummary();
    });
    stopTripBtn.addEventListener('click', async ()=>{
      state.trip.active = false;
      startTripBtn.disabled = false;
      stopTripBtn.disabled = true;
      renderTripSummary();
      // Optionally persist to backend if token present
      const token = localStorage.getItem('auth_token');
      if(token && state.trip.startedAt){
        const payload = {
          startedAt: new Date(state.trip.startedAt).toISOString(),
          endedAt: new Date().toISOString(),
          meters: Math.round(state.trip.meters)
        };
        try{
          await fetch('/api/trips/stop', {
            method:'POST', headers:{'Content-Type':'application/json','Authorization':`Bearer ${token}`},
            body: JSON.stringify(payload)
          });
        }catch{}
      }
    });
    useCurrentBtn.addEventListener('click', async ()=>{
      if(!state.lastPosition){ setStatus('Waiting for current location…'); return; }
      const { lat, lon } = state.lastPosition;
      await setSource([lat, lon]);
      try{
        const r = await reverseGeocode(lat, lon);
        sourceInput.value = r.display_name || `${lat.toFixed(5)}, ${lon.toFixed(5)}`;
      }catch{}
    });

    // Set destination by clicking on map
    document.getElementById('map').addEventListener('click', ()=>{ /* allow map click via Leaflet */ });
    state.map.on('click', async (e)=>{
      await setDestination([e.latlng.lat, e.latlng.lng]);
      try{
        const r = await reverseGeocode(e.latlng.lat, e.latlng.lng);
        destInput.value = r.display_name || `${e.latlng.lat.toFixed(5)}, ${e.latlng.lng.toFixed(5)}`;
      }catch{}
    });
  }

  // Initialize
  initMap();
  wireEvents();
  startGeolocation();
})();



