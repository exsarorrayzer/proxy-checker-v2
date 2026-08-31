# Proxy Checker (Electron App)

High-performance asynchronous proxy checker packaged as a native **Electron** desktop app with a lightweight dashboard. Validates huge proxy lists fast and is fully offline-capable.

![Interface](interface.png)

**Warning:** This tool is developed for educational and legitimate purposes only. Check only proxies you have permission to use.

## Features

### Core Engine (async, Node.js)
- **Asynchronous scanning** — hundreds of concurrent connections, no thread overhead
- **Protocol support**: `http`, `https`, `socks4`, `socks5` (socks5h included)
- **Latency measurement** — per-proxy response time in ms
- **Anonymity detection** — transparent vs anonymous
- **Geo-location** — country, region, city, org via ipinfo.io
- **Speed-ordered results** — working proxies sorted by latency (fastest first)
- **Auto-categorization** — writes `working.txt` and `dead.txt`

### Native Desktop App (Electron)
- **Standalone desktop app** — no browser, no Python required
- **Custom app icon** — dark globe + green checkmark (installer + window + shortcut)
- **Windows installer** — one-click NSIS setup (also ships a portable `win-unpacked` exe)
- **TR / EN / RU language UI** — switch instantly from the header
- **Hamburger menu** — real routed pages (SPA, single-file UI)

### Dashboard Pages
- **Live Proxy Viewer** — real-time results streaming over WebSocket, with All/Working/Dead filter chips
- **Export / Download** — save results as Working (TXT), All (CSV), or All (JSON)
- **Test Latency** — re-measure latency for working proxies
- **Proxy List Editor** — edit `proxies.txt` live in the browser and save instantly
- **REST API docs** — built-in endpoint reference

### REST API
```
GET  /api/stats            all results + counts
POST /api/start            start scan {concurrency, timeout}
GET  /api/export?format=txt|csv|json[&status=working|dead]
GET  /api/test-latency?count=N&timeout=S
GET  /api/proxies          read proxies.txt
POST /api/proxies          save proxies.txt {content}
GET  /ws                   live results websocket
```

## Install & Run

### From source
```bash
npm install
npm start          # launch the desktop app
```

### Build the installer
```bash
npm run dist
# → dist/Proxy-Checker-Setup-<version>.exe
```

### Install the app
Run `dist/Proxy-Checker-Setup-1.0.0.exe` — it installs the app with a desktop + start-menu shortcut and uninstaller. Or run `dist/win-unpacked/Proxy Checker.exe` directly (portable).

## Usage
1. Open the app — the dashboard loads automatically
2. Add proxies to `proxies.txt` (one per line), or paste them in the **Proxy List Editor** page
3. Hit **Tara / Scan / Сканировать** on the home page
4. Live results stream in; export or re-test latency from the menu

## Proxy Format
```
ip:port
http://ip:port
https://ip:port
socks4://ip:port
socks5://ip:port
socks5h://ip:port
```

## Project Structure
```
main.js           Electron main process (window + embedded server)
server.js         async proxy checker + HTTP/WS backend (Node)
static/index.html single-file SPA UI (dark graphite / soft green, TR/EN/RU)
build/            app icon (icon.ico / icon.png)
dist/             build output (installer + unpacked exe)
proxies.txt       input proxy list
working.txt       live proxies output
dead.txt          dead proxies output
```

## Contact

Discord: rayzerw


