const http = require("http");
const https = require("https");
const { URL } = require("url");
const fs = require("fs");
const path = require("path");
const { SocksProxyAgent } = require("socks-proxy-agent");
const { HttpsProxyAgent } = require("https-proxy-agent");

const ROOT = __dirname;
let PROXY_FILE = path.join(ROOT, "proxies.txt");
let WORKING_FILE = path.join(ROOT, "working.txt");
let DEAD_FILE = path.join(ROOT, "dead.txt");
const CHECK_URL = "https://ipinfo.io/json";

function initDataDir(dir) {
  if (!dir) return;
  PROXY_FILE = path.join(dir, "proxies.txt");
  WORKING_FILE = path.join(dir, "working.txt");
  DEAD_FILE = path.join(dir, "dead.txt");
}

const state = {
  total: 0,
  working: 0,
  dead: 0,
  running: false,
  results: [],
};

const clients = new Set();

function now() {
  return Date.now();
}

function parseProxy(line) {
  if (!line) return null;
  let s = line.trim();
  if (!s) return null;
  let scheme = "http";
  let m = s.match(/^([a-z][a-z0-9]*):\/\/(.*)$/i);
  if (m) {
    scheme = m[1].toLowerCase();
    s = m[2];
  }
  const parts = s.split(":");
  if (parts.length >= 4 && /^\d+$/.test(parts[1])) {
    const host = parts[0];
    const port = parts[1];
    const user = parts[2];
    const pass = parts.slice(3).join(":");
    return (scheme === "socks5h" ? "socks5" : scheme) + "://" + user + ":" + pass + "@" + host + ":" + port;
  }
  return (scheme === "socks5h" ? "socks5" : scheme) + "://" + s;
}

function detectProtocol(url) {
  const scheme = url.split("://")[0].toLowerCase();
  if (scheme === "socks5h") return "socks5";
  if (["http", "https", "socks4", "socks5"].includes(scheme)) return scheme;
  return "http";
}

function fetchWithAgent(proxyUrl, timeoutMs) {
  const target = new URL(CHECK_URL);
  const proto = detectProtocol(proxyUrl);
  return new Promise((resolve) => {
    const started = now();
    let done = false;
    let timer = null;
    const finish = (res) => {
      if (done) return;
      done = true;
      if (timer) clearTimeout(timer);
      resolve(res);
    };
    let agent = null;
    if (proto === "socks4" || proto === "socks5") {
      agent = new SocksProxyAgent(proxyUrl);
    } else {
      agent = new HttpsProxyAgent(proxyUrl);
    }
    const mod = target.protocol === "https:" ? https : http;
    const reqOpts = {
      hostname: target.hostname,
      port: target.port,
      path: target.pathname + target.search,
      method: "GET",
      agent,
      headers: { "User-Agent": "proxy-checker/1.0" },
    };
    const req = mod.request(reqOpts, (res) => {
      let body = "";
      res.on("data", (c) => (body += c));
      res.on("end", () => {
        let json = null;
        try {
          json = JSON.parse(body);
        } catch (e) {
          json = null;
        }
        finish({
          ok: res.statusCode === 200 && json && json.ip,
          latency: (now() - started) / 1000,
          json,
        });
      });
    });
    timer = setTimeout(() => {
      req.destroy();
      finish({ ok: false, latency: (now() - started) / 1000, json: null });
    }, timeoutMs);
    req.on("error", () => finish({ ok: false, latency: (now() - started) / 1000, json: null }));
    req.end();
  });
}

async function checkOne(rawProxy, timeoutMs) {
  const proxy = parseProxy(rawProxy);
  const base = {
    proxy: proxy || rawProxy,
    protocol: proxy ? detectProtocol(proxy) : "http",
    status: "dead",
    latency_ms: null,
    ip: null,
    country: null,
    region: null,
    city: null,
    org: null,
    anonymity: null,
    error: null,
  };
  if (!proxy) return base;
  const r = await fetchWithAgent(proxy, timeoutMs);
  if (r.ok) {
    base.status = "working";
    base.latency_ms = Math.round(r.latency * 1000);
    base.ip = (r.json && r.json.ip) || null;
    base.country = (r.json && r.json.country) || null;
    base.region = (r.json && r.json.region) || null;
    base.city = (r.json && r.json.city) || null;
    base.org = (r.json && r.json.org) || null;
    const privacy = (r.json && r.json.privacy) || {};
    base.anonymity = privacy.proxy ? "anonymous" : "transparent";
  } else {
    base.error = "request failed";
  }
  return base;
}

function loadProxies() {
  if (!fs.existsSync(PROXY_FILE)) return [];
  const lines = fs.readFileSync(PROXY_FILE, "utf-8").split(/\r?\n/);
  const out = [];
  for (const l of lines) {
    const p = parseProxy(l);
    if (p) out.push(p);
  }
  return out;
}

function saveResults(results) {
  const alive = results.filter((r) => r.status === "working").map((r) => r.proxy);
  const dead = results.filter((r) => r.status !== "working").map((r) => r.proxy);
  fs.writeFileSync(WORKING_FILE, alive.join("\n") + (alive.length ? "\n" : ""));
  fs.writeFileSync(DEAD_FILE, dead.join("\n") + (dead.length ? "\n" : ""));
  return [alive, dead];
}

function broadcast(payload) {
  const data = JSON.stringify(payload);
  for (const ws of clients) {
    try {
      ws.send(data);
    } catch (e) {
      clients.delete(ws);
    }
  }
}

function statsPayload() {
  return {
    total: state.total,
    working: state.working,
    dead: state.dead,
    running: state.running,
  };
}

function filterResults(status) {
  const r = state.results;
  if (status === "working") return r.filter((x) => x.status === "working");
  if (status === "dead") return r.filter((x) => x.status === "dead");
  return r.slice();
}

function toTxt(results) {
  return results.map((r) => r.proxy).join("\n") + (results.length ? "\n" : "");
}

function toCsv(results) {
  const esc = (v) => {
    const s = v == null ? "" : String(v);
    return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  };
  const head = ["proxy", "protocol", "status", "latency_ms", "ip", "country", "region", "city", "org", "anonymity"];
  const rows = [head.join(",")];
  for (const r of results) {
    rows.push([r.proxy, r.protocol, r.status, r.latency_ms, r.ip, r.country, r.region, r.city, r.org, r.anonymity].map(esc).join(","));
  }
  return rows.join("\n") + "\n";
}

async function runScan(concurrency, timeoutS) {
  const proxies = loadProxies();
  if (!proxies.length) {
    throw new Error("No proxies in proxies.txt");
  }
  state.total = proxies.length;
  state.working = 0;
  state.dead = 0;
  state.running = true;
  state.results = [];
  state.started = now();
  const timeoutMs = Math.max(1000, Math.round((timeoutS || 6) * 1000));
  let idx = 0;
  const workers = [];
  const lim = Math.min(concurrency || 200, proxies.length);
  const push = async () => {
    while (idx < proxies.length) {
      const i = idx++;
      const res = await checkOne(proxies[i], timeoutMs);
      state.results.push(res);
      if (res.status === "working") state.working++;
      else state.dead++;
      broadcast({ type: "result", result: res, stats: statsPayload() });
    }
  };
  for (let i = 0; i < lim; i++) workers.push(push());
  await Promise.all(workers);
  state.running = false;
  saveResults(state.results);
  broadcast({ type: "done", ...statsPayload() });
  return { total: state.total, working: state.working, dead: state.dead };
}

async function reTestLatency(count, timeoutS) {
  const timeoutMs = Math.max(1000, Math.round((timeoutS || 6) * 1000));
  const working = state.results.filter((r) => r.status === "working");
  const target = count && count > 0 ? working.slice(0, count) : working;
  const out = [];
  for (const p of target) {
    const res = await checkOne(p.proxy, timeoutMs);
    out.push(res.status === "working" ? res : { ...p, latency_ms: null });
  }
  for (const p of out) {
    const hit = state.results.find((x) => x.proxy === p.proxy);
    if (hit) hit.latency_ms = p.latency_ms;
  }
  return out;
}

function readProxyFile() {
  const text = fs.existsSync(PROXY_FILE) ? fs.readFileSync(PROXY_FILE, "utf-8") : "";
  const lines = text.split(/\r?\n/).filter((l) => l.trim());
  return { content: text, count: lines.length };
}

function writeProxyFile(content) {
  if (typeof content !== "string") throw new Error("content must be string");
  fs.writeFileSync(PROXY_FILE, content, "utf-8");
  const count = content.split(/\r?\n/).filter((l) => l.trim()).length;
  return { ok: true, saved: count };
}

function sendJson(res, code, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(code, { "Content-Type": "application/json; charset=utf-8" });
  res.end(body);
}

function sendFile(res, text, contentType, filename) {
  res.writeHead(200, {
    "Content-Type": contentType + "; charset=utf-8",
    "Content-Disposition": 'attachment; filename="' + filename + '"',
  });
  res.end(text);
}

function serveIndex(res) {
  const html = fs.readFileSync(path.join(ROOT, "static", "index.html"), "utf-8");
  res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
  res.end(html);
}

function startServer(port, cb) {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, "http://localhost");
    const pathname = url.pathname;

    if (req.method === "GET" && (pathname === "/" || pathname === "/index.html")) {
      return serveIndex(res);
    }
    if (req.method === "GET" && pathname === "/api/stats") {
      return sendJson(res, 200, { ...statsPayload(), results: state.results.slice(-200) });
    }
    if (req.method === "POST" && pathname === "/api/start") {
      let body = "";
      req.on("data", (c) => (body += c));
      req.on("end", async () => {
        if (state.running) return sendJson(res, 409, { error: "scan already running" });
        let data = {};
        try {
          data = body ? JSON.parse(body) : {};
        } catch (e) {}
        const concurrency = Math.max(1, parseInt(data.concurrency) || 200);
        const timeout = parseFloat(data.timeout) || 6;
        try {
          const r = await runScan(concurrency, timeout);
          sendJson(res, 200, { ok: true, ...r });
        } catch (err) {
          sendJson(res, 400, { error: err.message });
        }
      });
      return;
    }
    if (req.method === "GET" && pathname === "/api/export") {
      const fmt = url.searchParams.get("format") || "json";
      const status = url.searchParams.get("status");
      const results = filterResults(status);
      if (fmt === "txt") return sendFile(res, toTxt(results), "text/plain", "proxies.txt");
      if (fmt === "csv") return sendFile(res, toCsv(results), "text/csv", "proxies.csv");
      return sendJson(res, 200, { results, count: results.length });
    }
    if (req.method === "GET" && pathname === "/api/test-latency") {
      const count = parseInt(url.searchParams.get("count")) || 0;
      const timeout = parseFloat(url.searchParams.get("timeout")) || 6;
      reTestLatency(count, timeout)
        .then((results) => sendJson(res, 200, { results, count: results.length }))
        .catch(() => sendJson(res, 400, { error: "no working proxies" }));
      return;
    }
    if (req.method === "GET" && pathname === "/api/proxies") {
      return sendJson(res, 200, readProxyFile());
    }
    if (req.method === "POST" && pathname === "/api/proxies") {
      let body = "";
      req.on("data", (c) => (body += c));
      req.on("end", () => {
        let data = {};
        try {
          data = JSON.parse(body || "{}");
        } catch (e) {}
        try {
          sendJson(res, 200, writeProxyFile(data.content));
        } catch (err) {
          sendJson(res, 400, { error: err.message });
        }
      });
      return;
    }
    sendJson(res, 404, { error: "not found" });
  });

  server.on("upgrade", (req, socket) => {
    const url = new URL(req.url, "http://localhost");
    if (url.pathname !== "/ws") return socket.destroy();
    socket.setNoDelay(true);
    const handshake =
      "HTTP/1.1 101 Switching Protocols\r\n" +
      "Upgrade: websocket\r\n" +
      "Connection: Upgrade\r\n" +
      "Sec-WebSocket-Accept: " +
      acceptKey(req.headers["sec-websocket-key"]) +
      "\r\n\r\n";
    socket.write(handshake);
    const ws = makeWs(socket);
    clients.add(ws);
    ws.send(JSON.stringify({ type: "init", ...statsPayload() }));
    socket.on("close", () => clients.delete(ws));
    socket.on("error", () => clients.delete(ws));
  });

  server.listen(port, "127.0.0.1", () => cb(server));
  return server;
}

function acceptKey(key) {
  const crypto = require("crypto");
  const G = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";
  return crypto.createHash("sha1").update(key + G).digest("base64");
}

function makeWs(socket) {
  const ws = {
    send(data) {
      try {
        const payload = Buffer.from(data, "utf-8");
        const len = payload.length;
        let header;
        if (len < 126) {
          header = Buffer.from([0x81, len]);
        } else if (len < 65536) {
          header = Buffer.alloc(4);
          header[0] = 0x81;
          header[1] = 126;
          header.writeUInt16BE(len, 2);
        } else {
          header = Buffer.alloc(10);
          header[0] = 0x81;
          header[1] = 127;
          header.writeBigUInt64BE(BigInt(len), 2);
        }
        socket.write(Buffer.concat([header, payload]));
      } catch (e) {}
    },
  };
  return ws;
}

let _server=null;
function start(port, cb){ _server=startServer(port, cb); return stop; }
function stop(){ try{ if(_server) _server.close(); }catch(e){} }
module.exports = { start, stop, initDataDir, getFilePaths: () => ({ PROXY_FILE, WORKING_FILE, DEAD_FILE }), getState: () => state, ROOT };
