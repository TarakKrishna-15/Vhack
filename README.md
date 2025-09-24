# Travel & Speed Tracker

A minimal web app to:

- Detect your current location and estimate speed
- Geocode source/destination addresses
- Compute a driving route using OSRM and display it on an OpenStreetMap map

## Features

- Live geolocation with accuracy indicator
- Speed display in km/h (uses GPS speed when available)
- Address autocomplete via Nominatim (OpenStreetMap)
- Click on the map to set destination
- Drag source/destination markers; reverse geocode updates input fields
- Route summary (distance and ETA)
- Trip start/stop with live distance and duration summary

## Requirements

- A modern browser
- Served over `https://` or `http://localhost` for geolocation to work

## Quick start

From this folder:

### Option C: Full app with backend (signup/login)

1) Install dependencies
```bash
npm install
```
2) (Optional) set JWT secret
```bash
set JWT_SECRET=your-strong-secret   # PowerShell: $env:JWT_SECRET="your-strong-secret"
```
3) Start server
```bash
npm start
```
Open `http://localhost:3000`. Visit `/signup` or `/login`.

### Trip tracking
- Click "Start Trip" to begin accumulating distance/time from your GPS positions.
- Click "Stop Trip" to finalize. If logged in, the app sends the summary to `/api/trips/stop`.
- You can fetch recent trips via `GET /api/trips` with `Authorization: Bearer <token>`.

### Option A: Python (built-in)

```bash
python -m http.server 8000
```

Open `http://localhost:8000` in your browser.

### Option B: Node.js (serve)

```bash
npx --yes serve . -l 8000
```

Open `http://localhost:8000` in your browser.

## Notes

- Data sources: OpenStreetMap tiles, Nominatim for geocoding, OSRM for routing.
- Be kind to public services; this demo makes lightweight requests.
- If GPS `speed` is unavailable on your device, the display may show "—".

## Files

- `index.html` – UI layout and asset includes
- `style.css` – basic styling (dark theme)
- `app.js` – app logic (map, geolocation, geocoding, routing)



