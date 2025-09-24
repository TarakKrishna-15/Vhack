import 'dotenv/config';
import express from 'express';
import morgan from 'morgan';
import compression from 'compression';
import jwt from 'jsonwebtoken';
import bcrypt from 'bcryptjs';
import { LowSync } from 'lowdb';
import { JSONFileSync } from 'lowdb/node';
import { nanoid } from 'nanoid';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = process.env.PORT || 3000;
const JWT_SECRET = process.env.JWT_SECRET || 'dev-secret-change-me';

// Database setup (file-based JSON to avoid native build issues)
const dbFile = path.join(__dirname, 'app.json');
const adapter = new JSONFileSync(dbFile);
const db = new LowSync(adapter, { users: [], trips: [] });
db.read();
db.data ||= { users: [], trips: [] };
db.write();

// Middleware
app.use(morgan('dev'));
app.use(compression());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
// Redirect root to signup by default
app.use((req, res, next) => {
  if (req.method === 'GET' && (req.path === '/' || req.path === '')) {
    return res.redirect('/signup');
  }
  next();
});
// Static assets with basic caching
app.use(express.static(__dirname, {
  maxAge: '7d',
  setHeaders: (res, path) => {
    // Cache CSS/JS for a short period to improve perceived performance
    if (path.endsWith('.css') || path.endsWith('.js')) {
      res.setHeader('Cache-Control', 'public, max-age=604800'); // 7 days
    }
  }
}));

// Avoid noisy 404s for favicon
app.get('/favicon.ico', (req, res) => res.status(204).end());

// Helpers
function createToken(user){
  return jwt.sign({ sub: user.id, email: user.email }, JWT_SECRET, { expiresIn: '7d' });
}

// Weather proxy (Open-Meteo)
app.get('/api/weather', async (req, res)=>{
  try{
    const lat = parseFloat(req.query.lat);
    const lon = parseFloat(req.query.lon);
    if(!Number.isFinite(lat) || !Number.isFinite(lon)){
      return res.status(400).json({ error: 'invalid lat/lon' });
    }
    const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=temperature_2m,apparent_temperature,weather_code,wind_speed_10m,wind_direction_10m,relative_humidity_2m`;
    const r = await fetch(url);
    if(!r.ok){
      return res.status(502).json({ error: 'weather upstream failed' });
    }
    const data = await r.json();
    res.json(data);
  }catch(e){
    res.status(500).json({ error: 'weather failed' });
  }
});

// Routes
app.post('/api/signup', async (req, res)=>{
  try{
    const { email, password } = req.body;
    if(!email || !password) return res.status(400).json({ error: 'email and password required' });
    const existing = db.data.users.find(u => u.email.toLowerCase() === String(email).toLowerCase());
    if(existing) return res.status(409).json({ error: 'email already registered' });
    const password_hash = await bcrypt.hash(password, 12);
    const user = { id: nanoid(), email, password_hash, created_at: new Date().toISOString() };
    db.data.users.push(user);
    db.write();
    const token = createToken(user);
    res.json({ token, user: { id: user.id, email: user.email } });
  }catch(e){
    res.status(500).json({ error: 'signup failed' });
  }
});

app.post('/api/login', async (req, res)=>{
  try{
    const { email, password } = req.body;
    if(!email || !password) return res.status(400).json({ error: 'email and password required' });
    const user = db.data.users.find(u => u.email.toLowerCase() === String(email).toLowerCase());
    if(!user) return res.status(401).json({ error: 'invalid credentials' });
    const ok = await bcrypt.compare(password, user.password_hash);
    if(!ok) return res.status(401).json({ error: 'invalid credentials' });
    const token = createToken(user);
    res.json({ token, user: { id: user.id, email: user.email } });
  }catch(e){
    res.status(500).json({ error: 'login failed' });
  }
});

// Example protected route
app.get('/api/me', (req, res)=>{
  const auth = req.headers.authorization || '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7) : null;
  if(!token) return res.status(401).json({ error: 'missing token' });
  try{
    const payload = jwt.verify(token, JWT_SECRET);
    res.json({ user: { id: payload.sub, email: payload.email } });
  }catch{
    res.status(401).json({ error: 'invalid token' });
  }
});

// Trip endpoints (store finished trips)
app.post('/api/trips/stop', (req, res)=>{
  const auth = req.headers.authorization || '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7) : null;
  if(!token) return res.status(401).json({ error: 'missing token' });
  let payload;
  try{ payload = jwt.verify(token, JWT_SECRET); }catch{ return res.status(401).json({ error: 'invalid token' }); }
  const { startedAt, endedAt, meters } = req.body || {};
  if(!startedAt || !endedAt || typeof meters !== 'number'){
    return res.status(400).json({ error: 'invalid payload' });
  }
  const trip = {
    id: nanoid(),
    user_id: payload.sub,
    started_at: startedAt,
    ended_at: endedAt,
    meters: Math.max(0, Math.round(meters)),
    created_at: new Date().toISOString()
  };
  db.data.trips.unshift(trip);
  db.write();
  res.json({ id: trip.id });
});

app.get('/api/trips', (req, res)=>{
  const auth = req.headers.authorization || '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7) : null;
  if(!token) return res.status(401).json({ error: 'missing token' });
  let payload;
  try{ payload = jwt.verify(token, JWT_SECRET); }catch{ return res.status(401).json({ error: 'invalid token' }); }
  const rows = db.data.trips.filter(t => t.user_id === payload.sub).slice(0, 50).map(t => ({ id: t.id, started_at: t.started_at, ended_at: t.ended_at, meters: t.meters }));
  res.json({ trips: rows });
});

app.get('/login', (req, res)=>{
  res.sendFile(path.join(__dirname, 'login.html'));
});

app.get('/signup', (req, res)=>{
  res.sendFile(path.join(__dirname, 'signup.html'));
});

app.listen(PORT, ()=>{
  console.log(`Server listening on http://localhost:${PORT}`);
});


