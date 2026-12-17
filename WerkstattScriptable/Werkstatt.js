// Variables used by Scriptable.
// These must be at the very top of the file. Do not edit.
// icon-color: deep-gray; icon-glyph: tools;

/*
 * Werkstatt – Übersicht & Widget für Scriptable (iPhone)
 *
 * Geräte: SMA, Shelly, Klarstein/Tuya, Bambu Lab (Cloud), Blink, IP-Kamera, eigene JSON-Quelle.
 * Einrichtung: Skript in Scriptable antippen → „Gerät hinzufügen“.
 * Widget: Scriptable-Widget auf den Homescreen, Skript „Werkstatt“ wählen.
 *         Parameter „kamera“ zeigt ein Kamerabild, „kamera:2“ die zweite Kamera.
 * Zugangsdaten liegen nur im Schlüsselbund dieses iPhones.
 */

const VERSION = "0.1";
const STORE_KEY = "werkstatt.devices.v1";
const TIMEOUT = 10;

// ───────────────────────── Gerätetypen & Formularfelder ─────────────────────────

const TYPES = {
  bambu: {
    title: "Bambu Lab Drucker (Cloud)", icon: "printer.fill", defaultName: "Drucker",
    fields: [
      { key: "region", label: "Region", choices: [["global", "Weltweit/Europa"], ["china", "China"]], default: "global" },
      { key: "email", label: "E-Mail (Bambu-Konto)" },
      { key: "password", label: "Passwort", secret: true },
      { key: "printer", label: "Druckername (leer = alle)" },
    ],
  },
  sma: {
    title: "SMA Wechselrichter", icon: "sun.max.fill", defaultName: "PV-Anlage",
    fields: [
      { key: "mode", label: "Gerätetyp", choices: [["webconnect", "Sunny Boy / Tripower (WebConnect)"], ["ennexos", "ennexOS (Tripower X, Data Manager, Home Manager 2.0)"]], default: "webconnect" },
      { key: "host", label: "IP-Adresse, z. B. 192.168.1.20" },
      { key: "userGroup", label: "Benutzergruppe", choices: [["usr", "Benutzer"], ["istl", "Installateur"]], default: "usr", showIf: ["mode", "webconnect"] },
      { key: "username", label: "Benutzername", showIf: ["mode", "ennexos"] },
      { key: "password", label: "Passwort", secret: true },
    ],
  },
  shelly: {
    title: "Shelly", icon: "powerplug.fill", defaultName: "Shelly",
    fields: [
      { key: "mode", label: "Verbindung", choices: [["local", "Lokal (IP im WLAN)"], ["cloud", "Shelly Cloud"]], default: "local" },
      { key: "host", label: "IP-Adresse, z. B. 192.168.1.30", showIf: ["mode", "local"] },
      { key: "password", label: "Passwort (falls gesetzt)", secret: true, showIf: ["mode", "local"] },
      { key: "cloudServer", label: "Server-URL, z. B. https://shelly-xx-eu.shelly.cloud", showIf: ["mode", "cloud"] },
      { key: "authKey", label: "Auth-Key", secret: true, showIf: ["mode", "cloud"] },
      { key: "deviceId", label: "Geräte-ID (leer = alle)", showIf: ["mode", "cloud"] },
      { key: "role", label: "Leistung zählt als", choices: [["auto", "Automatisch"], ["consumption", "Verbrauch"], ["grid", "Netz (Bezug/Einspeisung)"], ["production", "Erzeugung (Balkonkraftwerk)"]], default: "auto" },
    ],
  },
  tuya: {
    title: "Klarstein / Tuya (Luftentfeuchter)", icon: "humidity.fill", defaultName: "Luftentfeuchter",
    fields: [
      { key: "region", label: "Rechenzentrum", choices: [["openapi.tuyaeu.com", "Europa"], ["openapi.tuyaus.com", "USA"], ["openapi.tuyacn.com", "China"], ["openapi.tuyain.com", "Indien"]], default: "openapi.tuyaeu.com" },
      { key: "accessId", label: "Access ID" },
      { key: "accessSecret", label: "Access Secret", secret: true },
      { key: "deviceId", label: "Geräte-ID" },
    ],
  },
  blink: {
    title: "Blink Kameras (experimentell)", icon: "video.fill", defaultName: "Blink",
    fields: [
      { key: "email", label: "E-Mail" },
      { key: "password", label: "Passwort", secret: true },
    ],
  },
  ipcam: {
    title: "IP-Kamera (Snapshot-URL)", icon: "web.camera.fill", defaultName: "Kamera",
    fields: [
      { key: "url", label: "Snapshot-URL (liefert JPEG)" },
      { key: "username", label: "Benutzer (optional)" },
      { key: "password", label: "Passwort", secret: true },
    ],
  },
  json: {
    title: "Eigene JSON-Quelle", icon: "curlybraces", defaultName: "Sensor",
    fields: [
      { key: "url", label: "URL" },
      { key: "mappings", label: "Werte: Name|Pfad|Einheit|Rolle; Name|Pfad|… (mit ; getrennt)" },
    ],
  },
};

// ───────────────────────── Speicher ─────────────────────────

function loadDevices() {
  if (!Keychain.contains(STORE_KEY)) return [];
  try { return JSON.parse(Keychain.get(STORE_KEY)); } catch (e) { return []; }
}
function saveDevices(devices) { Keychain.set(STORE_KEY, JSON.stringify(devices)); }

function cacheGet(dev, key) {
  const k = `werkstatt.${dev.id}.${key}`;
  if (!Keychain.contains(k)) return null;
  try { return JSON.parse(Keychain.get(k)); } catch (e) { return null; }
}
function cacheSet(dev, key, value) {
  const k = `werkstatt.${dev.id}.${key}`;
  if (value === null || value === undefined) { if (Keychain.contains(k)) Keychain.remove(k); }
  else Keychain.set(k, JSON.stringify(value));
}

function setting(dev, key) {
  const v = dev.settings[key];
  if (v !== undefined && v !== "") return String(v).trim();
  const f = TYPES[dev.type].fields.find((f) => f.key === key);
  return f && f.default ? f.default : "";
}

// ───────────────────────── Hilfsfunktionen ─────────────────────────

class ProviderError extends Error {}
const fail = (msg) => { throw new ProviderError(msg); };
const need = (dev, key, label) => setting(dev, key) || fail(`Bitte „${label}“ in den Einstellungen ausfüllen.`);

function baseURL(raw, scheme) {
  let s = String(raw || "").trim();
  if (!s) fail("Bitte die IP-Adresse eintragen.");
  if (!s.includes("://")) s = `${scheme}://${s}`;
  return s.replace(/\/+$/, "");
}

async function http(url, opts = {}) {
  const r = new Request(url);
  r.method = opts.method || "GET";
  r.timeoutInterval = opts.timeout || TIMEOUT;
  r.allowInsecureRequest = !!opts.insecure;
  // Wichtig: Scriptable übernimmt Header nur, wenn das Objekt komplett zugewiesen wird –
  // nachträgliches r.headers["…"] = … geht verloren.
  const headers = Object.assign({}, opts.headers || {});
  if (opts.json !== undefined) {
    r.body = JSON.stringify(opts.json);
    headers["Content-Type"] = "application/json";
  } else if (opts.form) {
    r.body = Object.entries(opts.form).map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join("&");
    headers["Content-Type"] = "application/x-www-form-urlencoded";
  }
  r.headers = headers;
  let data;
  try {
    data = opts.image ? await r.loadImage() : await r.loadString();
  } catch (e) {
    const code = r.response && r.response.statusCode;
    if (code === 401 || code === 403) return { status: code, data: null, headers: r.response.headers || {} };
    fail(`Nicht erreichbar (${url.replace(/\?.*/, "")}). Im richtigen WLAN?`);
  }
  const status = (r.response && r.response.statusCode) || 0;
  return { status, data, headers: (r.response && r.response.headers) || {} };
}

async function httpJSON(url, opts = {}) {
  const res = await http(url, opts);
  if (res.status === 401 || res.status === 403) return { status: res.status, body: null, headers: res.headers };
  if (res.status >= 400 && !opts.allowErrors) fail(`HTTP ${res.status}: ${String(res.data || "").slice(0, 120)}`);
  let body = null;
  try { body = JSON.parse(res.data); } catch (e) { if (!opts.allowErrors) fail("Unerwartete Antwort vom Gerät."); }
  return { status: res.status, body, headers: res.headers };
}

function get(obj, path) {
  let cur = obj;
  for (const part of String(path).split(".")) {
    if (part === "") continue;
    if (cur === null || cur === undefined) return undefined;
    cur = Array.isArray(cur) && /^\d+$/.test(part) ? cur[Number(part)] : cur[part];
  }
  return cur;
}
function num(v) {
  if (typeof v === "number") return isFinite(v) ? v : undefined;
  if (typeof v === "string" && v.trim() !== "") { const n = Number(v.replace(",", ".")); return isFinite(n) ? n : undefined; }
  return undefined;
}

const nf = (v, d) => v.toLocaleString("de-DE", { minimumFractionDigits: d, maximumFractionDigits: d });
function fmt(v, unit) {
  if (v === undefined || v === null) return "–";
  switch (unit) {
    case "W": return Math.abs(v) >= 1000 ? `${nf(v / 1000, 2)} kW` : `${nf(v, 0)} W`;
    case "Wh": return Math.abs(v) >= 1e6 ? `${nf(v / 1e6, 2)} MWh` : Math.abs(v) >= 1000 ? `${nf(v / 1000, 1)} kWh` : `${nf(v, 0)} Wh`;
    case "°C": return `${nf(v, 1)} °C`;
    case "%": return `${nf(v, 0)} %`;
    case "": return nf(v, Number.isInteger(v) ? 0 : 2);
    default: return `${nf(v, Number.isInteger(v) ? 0 : 1)} ${unit}`;
  }
}
function fmtDuration(min) {
  const h = Math.floor(min / 60), m = Math.round(min % 60);
  return h > 0 ? `${h} h ${m} min` : `${m} min`;
}
function timeOf(date) {
  const df = new DateFormatter(); df.useNoDateStyle(); df.useShortTimeStyle();
  return df.string(date);
}

function metric(label, value, unit = "", role = "info", total = false) { return { label, value, unit, role, total }; }
function textMetric(label, text) { return { label, text }; }
function display(m) { return m.text !== undefined ? m.text : fmt(m.value, m.unit); }

// ───────────────────────── SHA-256 / HMAC (für Tuya & Shelly) ─────────────────────────

function utf8(s) { return Array.from(unescape(encodeURIComponent(s)), (c) => c.charCodeAt(0)); }
function hex(bytes, upper = false) { const h = bytes.map((b) => b.toString(16).padStart(2, "0")).join(""); return upper ? h.toUpperCase() : h; }

function sha256(bytes) {
  const K = [0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da, 0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070, 0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2];
  const H = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
  const msg = bytes.slice();
  const bitLen = bytes.length * 8;
  msg.push(0x80);
  while (msg.length % 64 !== 56) msg.push(0);
  for (let i = 7; i >= 0; i--) msg.push(i >= 4 ? 0 : (bitLen >>> (8 * i)) & 0xff);
  const rotr = (x, n) => (x >>> n) | (x << (32 - n));
  const w = new Array(64);
  for (let off = 0; off < msg.length; off += 64) {
    for (let i = 0; i < 16; i++) w[i] = (msg[off + 4 * i] << 24) | (msg[off + 4 * i + 1] << 16) | (msg[off + 4 * i + 2] << 8) | msg[off + 4 * i + 3];
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) | 0;
    }
    let [a, b, c, d, e, f, g, h] = H;
    for (let i = 0; i < 64; i++) {
      const t1 = (h + (rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)) + ((e & f) ^ (~e & g)) + K[i] + w[i]) | 0;
      const t2 = ((rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) | 0;
      h = g; g = f; f = e; e = (d + t1) | 0; d = c; c = b; b = a; a = (t1 + t2) | 0;
    }
    H[0] = (H[0] + a) | 0; H[1] = (H[1] + b) | 0; H[2] = (H[2] + c) | 0; H[3] = (H[3] + d) | 0;
    H[4] = (H[4] + e) | 0; H[5] = (H[5] + f) | 0; H[6] = (H[6] + g) | 0; H[7] = (H[7] + h) | 0;
  }
  const out = [];
  for (const x of H) out.push((x >>> 24) & 0xff, (x >>> 16) & 0xff, (x >>> 8) & 0xff, x & 0xff);
  return out;
}
const sha256hex = (s) => hex(sha256(utf8(s)));

function hmacSha256(keyStr, msgStr) {
  let key = utf8(keyStr);
  if (key.length > 64) key = sha256(key);
  while (key.length < 64) key.push(0);
  const ipad = key.map((b) => b ^ 0x36), opad = key.map((b) => b ^ 0x5c);
  return sha256(opad.concat(sha256(ipad.concat(utf8(msgStr)))));
}

// ───────────────────────── Shelly ─────────────────────────

async function fetchShelly(dev) {
  const roleOverride = setting(dev, "role") === "auto" ? null : setting(dev, "role");
  if (setting(dev, "mode") === "cloud") {
    const server = baseURL(need(dev, "cloudServer", "Server-URL"), "https");
    const key = need(dev, "authKey", "Auth-Key");
    const id = setting(dev, "deviceId");
    if (id) {
      const { body } = await httpJSON(`${server}/device/status`, { method: "POST", form: { id, auth_key: key } });
      if (body.isok === false) fail(`Shelly Cloud: ${JSON.stringify(body.errors || {})}`);
      const res = { metrics: shellyMetrics(get(body, "data.device_status"), null, roleOverride) };
      if (get(body, "data.online") === false) { res.status = "warn"; res.message = "Gerät offline"; }
      return res;
    }
    const { body } = await httpJSON(`${server}/device/all_status`, { method: "POST", form: { auth_key: key } });
    if (body.isok === false) fail(`Shelly Cloud: ${JSON.stringify(body.errors || {})}`);
    const all = get(body, "data.devices_status") || {};
    let metrics = [];
    for (const devId of Object.keys(all).sort()) {
      const st = all[devId];
      metrics = metrics.concat(shellyMetrics(st, get(st, "_dev_info.code") || devId, roleOverride));
    }
    return { metrics };
  }

  const base = baseURL(setting(dev, "host"), "http");
  const pass = setting(dev, "password");
  // Gen2+ (Plus/Pro/Gen3/Gen4): JSON-RPC
  const rpc = { id: 1, method: "Shelly.GetStatus" };
  let r = await httpJSON(`${base}/rpc`, { method: "POST", json: rpc, allowErrors: true });
  if (r.status === 401) {
    if (!pass) fail("Shelly verlangt ein Passwort.");
    const wwwAuth = r.headers["WWW-Authenticate"] || r.headers["Www-Authenticate"] || "";
    const realm = (wwwAuth.match(/realm="([^"]+)"/) || [])[1];
    const nonce = (wwwAuth.match(/nonce="?([^",]+)"?/) || [])[1];
    if (!realm || !nonce) fail("Shelly-Anmeldung fehlgeschlagen (kein Digest-Header).");
    const cnonce = Math.floor(Math.random() * 1e9);
    const ha1 = sha256hex(`admin:${realm}:${pass}`);
    const ha2 = sha256hex("dummy_method:dummy_uri");
    const response = sha256hex(`${ha1}:${nonce}:1:${cnonce}:auth:${ha2}`);
    rpc.auth = { realm, username: "admin", nonce: Number(nonce) || nonce, cnonce, response, algorithm: "SHA-256" };
    r = await httpJSON(`${base}/rpc`, { method: "POST", json: rpc, allowErrors: true });
    if (r.status === 401) fail("Shelly: Passwort falsch.");
  }
  if (r.status === 200 && r.body && r.body.result) {
    return { metrics: shellyMetrics(r.body.result, null, roleOverride) };
  }
  // Gen1
  const headers = pass ? { Authorization: "Basic " + Data.fromString(`admin:${pass}`).toBase64String() } : {};
  const g1 = await httpJSON(`${base}/status`, { headers });
  if (g1.status === 401) fail("Shelly: Passwort falsch.");
  return { metrics: shellyMetrics(g1.body, null, roleOverride) };
}

function shellyMetrics(st, deviceName, roleOverride) {
  const out = [];
  if (!st || typeof st !== "object") return out;
  const L = (s) => (deviceName ? `${deviceName} · ${s}` : s);
  const power = (name, v, role) => { if (num(v) !== undefined) out.push(metric(L(name), num(v), "W", roleOverride || role, true)); };
  const add = (name, v, unit, role = "info", total = false) => { if (num(v) !== undefined) out.push(metric(L(name), num(v), unit, role, total)); };
  const state = (name, on) => { if (typeof on === "boolean") out.push(textMetric(L(name), on ? "An" : "Aus")); };

  if (st.relays || st.meters || st.emeters) { // Gen1
    (st.relays || []).forEach((r, i) => state(`Relais ${i + 1}`, r.ison));
    (st.meters || []).forEach((m, i) => { power(`Leistung ${i + 1}`, m.power, "consumption"); add(`Energie ${i + 1}`, num(m.total) / 60, "Wh", "energy"); });
    (st.emeters || []).forEach((m, i) => { power(`Phase ${i + 1}`, m.power, "grid"); add(`Bezug ${i + 1}`, m.total, "Wh", "energy"); });
    add("Temperatur", get(st, "tmp.tC"), "°C", "temperature");
    add("Luftfeuchte", get(st, "hum.value"), "%", "humidity", true);
    return out;
  }
  for (const key of Object.keys(st).sort()) {
    const c = st[key];
    if (!c || typeof c !== "object") continue;
    const [type, idx] = key.split(":");
    const n = (Number(idx) || 0) + 1;
    switch (type) {
      case "switch": case "pm1": case "cover": case "light":
        state(`Kanal ${n}`, c.output);
        power(`Kanal ${n} Leistung`, c.apower, "consumption");
        add(`Kanal ${n} Energie`, get(c, "aenergy.total"), "Wh", "energy");
        add(`Kanal ${n} Temperatur`, get(c, "temperature.tC"), "°C", "temperature");
        break;
      case "em":
        power("Leistung gesamt", c.total_act_power, "grid");
        break;
      case "em1":
        power(`Leistung ${n}`, c.act_power, "grid");
        break;
      case "emdata":
        add("Bezug gesamt", c.total_act, "Wh", "energy");
        add("Einspeisung gesamt", c.total_act_ret, "Wh", "energy");
        break;
      case "temperature": add(`Temperatur ${n}`, c.tC, "°C", "temperature"); break;
      case "humidity": add(`Luftfeuchte ${n}`, c.rh, "%", "humidity", true); break;
      case "devicepower": add("Batterie", get(c, "battery.percent"), "%"); break;
    }
  }
  return out;
}

// ───────────────────────── SMA ─────────────────────────

async function fetchSMA(dev) {
  const base = baseURL(setting(dev, "host"), "https");
  const pass = need(dev, "password", "Passwort");
  if (setting(dev, "mode") === "ennexos") return fetchEnnexOS(dev, base, pass);

  const KEYS = { ac: "6100_40263F00", dc: "6380_40251E00", total: "6400_00260100", day: "6400_00262200", health: "6180_08214800" };
  const login = async () => {
    const { body } = await httpJSON(`${base}/dyn/login.json`, { method: "POST", json: { right: setting(dev, "userGroup"), pass }, insecure: true });
    const sid = get(body, "result.sid");
    if (sid) { cacheSet(dev, "sid", sid); return sid; }
    if (body && body.err === 503) fail("Zu viele offene Sitzungen am Wechselrichter – in ein paar Minuten erneut versuchen.");
    fail("SMA-Anmeldung fehlgeschlagen – Passwort prüfen.");
  };
  // Sitzung wiederverwenden: SMA erlaubt nur wenige gleichzeitige Anmeldungen.
  let sid = cacheGet(dev, "sid") || (await login());
  const read = async () => httpJSON(`${base}/dyn/getValues.json?sid=${encodeURIComponent(sid)}`, {
    method: "POST", json: { destDev: [], keys: Object.values(KEYS) }, insecure: true, allowErrors: true,
  });
  let { status, body } = await read();
  if (status === 401 || !body || body.err === 401 || !body.result) {
    sid = await login();
    ({ status, body } = await read());
  }
  const device = body && body.result ? Object.values(body.result)[0] : null;
  if (!device) fail("Unerwartete Antwort vom Wechselrichter.");
  const vals = (k) => get(device, `${k}.1`) || [];
  const first = (k) => num(get(vals(k)[0], "val"));

  const metrics = [metric("PV-Leistung", first(KEYS.ac) || 0, "W", "production", true)];
  const dc = vals(KEYS.dc).map((x) => num(x.val)).filter((x) => x !== undefined);
  if (dc.length > 1) dc.forEach((w, i) => metrics.push(metric(`String ${i + 1}`, w, "W")));
  if (first(KEYS.day) !== undefined) metrics.push(metric("Ertrag heute", first(KEYS.day), "Wh", "energy"));
  if (first(KEYS.total) !== undefined) metrics.push(metric("Ertrag gesamt", first(KEYS.total), "Wh", "energy"));

  const res = { metrics };
  const tag = num(get(vals(KEYS.health)[0], "val.0.tag"));
  if (tag === 35) { res.status = "error"; res.message = "Wechselrichter meldet Fehler"; }
  else if (tag === 455) { res.status = "warn"; res.message = "Wechselrichter meldet Warnung"; }
  else if (tag === 303) { res.status = "warn"; res.message = "Wechselrichter aus"; }
  return res;
}

async function fetchEnnexOS(dev, base, pass) {
  const login = async () => {
    const { body } = await httpJSON(`${base}/api/v1/token`, {
      method: "POST", insecure: true,
      form: { grant_type: "password", username: setting(dev, "username"), password: pass },
    });
    if (!body || !body.access_token) fail("SMA-Anmeldung fehlgeschlagen – Zugangsdaten prüfen.");
    cacheSet(dev, "token", body.access_token);
    return body.access_token;
  };
  let token = cacheGet(dev, "token") || (await login());
  const read = () => httpJSON(`${base}/api/v1/measurements/live`, {
    method: "POST", json: [{ componentId: "IGULD:SELF" }], insecure: true,
    headers: { Authorization: `Bearer ${token}` },
  });
  let r = await read();
  if (r.status === 401 || r.status === 403) { token = await login(); r = await read(); }
  const values = {};
  for (const ch of r.body || []) {
    const v = num(get(ch, "values.0.value"));
    if (ch.channelId && v !== undefined) values[ch.channelId] = v;
  }
  const known = [
    ["Measurement.GridMs.TotW.Pv", "PV-Leistung", "W", "production", true],
    ["Measurement.Metering.GridMs.TotWIn", "Netzbezug", "W"],
    ["Measurement.Metering.GridMs.TotWOut", "Einspeisung", "W"],
    ["Measurement.GridMs.TotW.Cns", "Hausverbrauch", "W"],
    ["Measurement.Bat.ChaStt", "Batterie", "%"],
  ];
  const metrics = [];
  for (const [id, label, unit, role, total] of known) {
    if (values[id] !== undefined) { metrics.push(metric(label, values[id], unit, role, total)); delete values[id]; }
  }
  const inW = metrics.find((m) => m.label === "Netzbezug"), outW = metrics.find((m) => m.label === "Einspeisung");
  if (inW && outW) metrics.push(metric("Netz (Saldo)", inW.value - outW.value, "W", "grid", true));
  Object.keys(values).sort().slice(0, 6).forEach((id) => metrics.push(metric(id.replace("Measurement.", ""), values[id])));
  return { metrics };
}

// ───────────────────────── Tuya / Klarstein ─────────────────────────

async function tuyaGET(dev, path, token) {
  const clientId = need(dev, "accessId", "Access ID");
  const secret = need(dev, "accessSecret", "Access Secret");
  const t = String(Date.now());
  const nonce = UUID.string();
  const stringToSign = ["GET", sha256hex(""), "", path].join("\n");
  const sign = hex(hmacSha256(secret, clientId + (token || "") + t + nonce + stringToSign), true);
  const headers = { client_id: clientId, sign, t, nonce, sign_method: "HMAC-SHA256" };
  if (token) headers.access_token = token;
  const { body } = await httpJSON(`https://${setting(dev, "region")}${path}`, { headers });
  return body;
}

async function fetchTuya(dev) {
  const deviceId = need(dev, "deviceId", "Geräte-ID");
  const tokenInfo = async (force) => {
    const cached = cacheGet(dev, "token");
    if (!force && cached && cached.expires > Date.now()) return cached.token;
    const body = await tuyaGET(dev, "/v1.0/token?grant_type=1");
    if (!body || !body.success) fail(`Tuya-Anmeldung fehlgeschlagen: ${(body && body.msg) || "Access ID/Secret prüfen"}`);
    const token = body.result.access_token;
    cacheSet(dev, "token", { token, expires: Date.now() + ((body.result.expire_time || 3600) - 120) * 1000 });
    return token;
  };
  let body = await tuyaGET(dev, `/v1.0/devices/${deviceId}`, await tokenInfo(false));
  if (!body.success && (body.code === 1010 || body.code === 1011)) body = await tuyaGET(dev, `/v1.0/devices/${deviceId}`, await tokenInfo(true));
  if (!body.success) fail(`Tuya: ${body.msg || "Fehler"} (${body.code})`);

  const res = { metrics: [] };
  if (get(body, "result.online") === false) { res.status = "warn"; res.message = "Gerät offline"; }
  const tr = { auto: "Automatik", manual: "Manuell", sleep: "Nacht", dry: "Wäsche trocknen", laundry: "Wäsche trocknen", continuous: "Dauerbetrieb", low: "Niedrig", mid: "Mittel", middle: "Mittel", high: "Hoch", strong: "Stark" };
  const t = (v) => tr[String(v).toLowerCase()] || String(v);
  let on = null;
  for (const { code, value } of get(body, "result.status") || []) {
    switch (code) {
      case "switch": on = value === true; res.metrics.push(textMetric("Betrieb", on ? "An" : "Aus")); break;
      case "humidity_indoor": case "humidity_current": case "cur_humidity": case "humidity_value":
        res.metrics.push(metric("Luftfeuchte", num(value), "%", "humidity", true)); break;
      case "dehumidify_set_value": case "humidity_set":
        res.metrics.push(metric("Ziel-Luftfeuchte", num(value), "%")); break;
      case "dehumidify_set_enum": res.metrics.push(textMetric("Ziel-Luftfeuchte", String(value))); break;
      case "temp_indoor": case "temp_current": case "cur_temp":
        res.metrics.push(metric("Temperatur", num(value), "°C", "temperature")); break;
      case "mode": res.metrics.push(textMetric("Modus", t(value))); break;
      case "fan_speed_enum": case "fan_speed": res.metrics.push(textMetric("Lüfter", t(value))); break;
      case "fault": {
        const bits = num(value) || 0; // Bitmaske, Bit 0 = Wassertank voll
        if (bits & 1) { res.status = "warn"; res.message = "Wassertank voll – bitte leeren"; }
        else if (bits) { res.status = "warn"; res.message = `Störung (Code ${bits})`; }
        break;
      }
      case "tankfull": case "tank_full":
        if (value === true) { res.status = "warn"; res.message = "Wassertank voll – bitte leeren"; }
        break;
      case "anion": case "child_lock": case "uv": case "sleep": case "countdown_set": case "countdown_left": break;
      default:
        if (typeof value === "boolean") res.metrics.push(textMetric(code, value ? "An" : "Aus"));
        else if (num(value) !== undefined) res.metrics.push(metric(code, num(value)));
        else if (typeof value === "string" && value.length < 24) res.metrics.push(textMetric(code, value));
    }
  }
  if (!res.status && on) { res.status = "active"; res.message = "Entfeuchtet"; }
  return res;
}

// ───────────────────────── Bambu Lab (Cloud) ─────────────────────────

// Keine Slicer-Kennungen (X-BBL-…) mitschicken: die lösen bei Bambu den Cloudflare-Bot-Schutz aus (HTTP 403).
const BAMBU_HEADERS = { Accept: "application/json" };

function bambuError(res) {
  const b = res.body || {};
  const text = b.message || b.error || b.msg || (typeof res.raw === "string" ? res.raw.slice(0, 160) : "");
  if (/incorrect password|password/i.test(text)) return "E-Mail oder Passwort falsch.";
  return `HTTP ${res.status}${text ? ": " + text : ""}`;
}

async function bambuPost(api, path, json) {
  const r = await http(`${api}${path}`, { method: "POST", json, headers: BAMBU_HEADERS });
  let body = null;
  try { body = JSON.parse(r.data); } catch (e) {}
  return { status: r.status, body, raw: r.data };
}

async function bambuToken(dev, interactive) {
  const cached = cacheGet(dev, "token");
  if (cached && cached.expires > Date.now()) return cached.token;
  const api = setting(dev, "region") === "china" ? "https://api.bambulab.cn" : "https://api.bambulab.com";
  const email = need(dev, "email", "E-Mail");
  const password = need(dev, "password", "Passwort");

  let res = await bambuPost(api, "/v1/user-service/user/login", { account: email, password, apiError: "" });
  if (res.status >= 400) fail(`Bambu-Anmeldung fehlgeschlagen: ${bambuError(res)}`);
  let body = res.body || {};
  if (!body.accessToken && body.loginType === "verifyCode") {
    if (!interactive) fail("Bambu möchte einen Bestätigungscode – Skript einmal in der Scriptable-App öffnen.");
    await bambuPost(api, "/v1/user-service/user/sendemail/code", { email, type: "codeLogin" });
    const code = await prompt("Bambu Lab", "Bambu hat dir einen Code per E-Mail geschickt.", "Code");
    if (!code) fail("Kein Code eingegeben.");
    res = await bambuPost(api, "/v1/user-service/user/login", { account: email, code });
    if (res.status >= 400) {
      const c = res.body && res.body.code;
      fail(c === 1 ? "Code abgelaufen – bitte erneut versuchen." : c === 2 ? "Code falsch – bitte erneut versuchen." : `Bambu: ${bambuError(res)}`);
    }
    body = res.body || {};
  } else if (!body.accessToken && body.loginType === "tfa") {
    fail("Dein Bambu-Konto nutzt Zwei-Faktor-Login per App – das unterstützt das Skript noch nicht.");
  }
  if (!body.accessToken) fail(`Bambu-Anmeldung fehlgeschlagen: ${bambuError(res)}`);
  const expires = Date.now() + Math.min(num(body.expiresIn) || 7776000, 7776000) * 1000 - 86400000;
  cacheSet(dev, "token", { token: body.accessToken, expires });
  return body.accessToken;
}

async function fetchBambu(dev, interactive) {
  const api = setting(dev, "region") === "china" ? "https://api.bambulab.cn" : "https://api.bambulab.com";
  let token = await bambuToken(dev, interactive);
  const call = (path) => httpJSON(`${api}${path}`, { headers: Object.assign({}, BAMBU_HEADERS, { Authorization: `Bearer ${token}` }), allowErrors: true });
  let bind = await call("/v1/iot-service/api/user/bind");
  if (bind.status === 401) { cacheSet(dev, "token", null); token = await bambuToken(dev, interactive); bind = await call("/v1/iot-service/api/user/bind"); }
  if (bind.status >= 400 || !bind.body) {
    if (bind.status === 401 || bind.status === 403) cacheSet(dev, "token", null);
    fail(`Druckerliste nicht abrufbar (HTTP ${bind.status}${bind.body && (bind.body.error || bind.body.message) ? ": " + (bind.body.error || bind.body.message) : ""}).`);
  }
  const all = get(bind.body, "devices") || [];
  let devices = all;
  const filter = setting(dev, "printer").toLowerCase();
  if (filter) devices = devices.filter((d) => String(d.name || "").toLowerCase().includes(filter));
  if (!devices.length) {
    if (filter && all.length) fail(`Kein Drucker mit „${filter}“ im Namen. Im Konto sind: ${all.map((d) => d.name).join(", ")}.`);
    fail(`Im Bambu-Konto ${setting(dev, "email")} ist kein Drucker verknüpft. Sind die Drucker evtl. mit einem anderen Bambu-Konto verbunden? (Bambu Handy → Drucker → Freigabe/Besitzer)`);
  }

  // Laufende Aufträge (Cloud liefert Fortschritt nur grob; Felder je nach Firmware)
  const print = await call("/v1/iot-service/api/user/print?force=true");
  const tasks = {};
  for (const t of get(print.body, "devices") || []) tasks[t.dev_id] = t;

  const stateText = { IDLE: "Bereit", PREPARE: "Vorbereitung", RUNNING: "Druckt", ACTIVE: "Druckt", PAUSE: "Pausiert", PAUSED: "Pausiert",
    FINISH: "Online", SUCCESS: "Online", FAIL: "Online", FAILED: "Online", OFFLINE: "Offline" };
  // Hinweis: Die Cloud meldet bei SUCCESS/FAILED nur das Ergebnis des letzten Cloud-Auftrags, nicht den Live-Zustand.
  const lastJob = { FINISH: "letzter Cloud-Auftrag fertig", SUCCESS: "letzter Cloud-Auftrag fertig", FAILED: "letzter Cloud-Auftrag fehlgeschlagen" };
  const res = { metrics: [], printers: [] };
  for (const d of devices) {
    // Maßgeblich ist print_status aus der Geräteliste. Die Auftragsliste (/user/print) enthält nur den
    // letzten Cloud-Auftrag und kann veraltet sein – ihre Details nutzen wir nur, wenn sie zum Status passen.
    let st = String(d.print_status || (d.online ? "IDLE" : "OFFLINE")).toUpperCase();
    if (st === "ACTIVE") st = "RUNNING";
    if (st === "FAIL") st = "FAILED";
    const task = tasks[d.dev_id] || {};
    const t = String(task.task_status || "").toUpperCase() === st ? task : {};
    const p = { name: d.name || d.dev_model_name || "Drucker", model: d.dev_product_name || d.dev_model_name || "", online: d.online !== false, state: st, stateText: stateText[st] || st };
    p.job = t.task_name || t.title || t.subtask_name || lastJob[st];
    p.percent = num(t.progress !== undefined ? t.progress : t.mc_percent);
    const remainSec = num(t.prediction !== undefined ? t.prediction : t.remain_time);
    if (remainSec !== undefined && ["RUNNING", "PREPARE", "PAUSE"].includes(st)) p.remainMin = remainSec / 60;
    if (p.percent === undefined && p.remainMin !== undefined && num(t.start_time)) {
      const elapsed = (Date.now() / 1000 - num(t.start_time)) / 60;
      if (elapsed > 0) p.percent = Math.round((elapsed / (elapsed + p.remainMin)) * 100);
    }
    p.cover = t.thumbnail || t.cover;
    res.printers.push(p);

    const prefix = devices.length > 1 ? `${p.name} · ` : "";
    res.metrics.push(textMetric(`${prefix}Status`, p.online ? p.stateText : "Offline"));
    if (p.job && ["RUNNING", "PREPARE", "PAUSE"].includes(st)) res.metrics.push(textMetric(`${prefix}Auftrag`, p.job));
    if (p.remainMin !== undefined) res.metrics.push(textMetric(`${prefix}Restzeit`, fmtDuration(p.remainMin)));
  }
  const running = res.printers.filter((p) => ["RUNNING", "PREPARE"].includes(p.state));
  if (res.printers.some((p) => p.state === "PAUSE" || p.state === "PAUSED")) {
    res.status = "warn"; res.message = `${res.printers.filter((p) => p.state.startsWith("PAUSE")).map((p) => p.name).join(", ")}: Druck pausiert – bitte in Bambu Handy prüfen`;
  }
  else if (running.length) { res.status = "active"; res.message = `${running.length} Druck${running.length > 1 ? "e" : ""} läuft`; }
  if (running.length === 1 && running[0].percent !== undefined) {
    const p = running[0];
    res.progress = { fraction: p.percent / 100, label: `${p.percent} %${p.remainMin !== undefined ? ` · fertig ca. ${timeOf(new Date(Date.now() + p.remainMin * 60000))}` : ""}` };
  }
  return res;
}

// ───────────────────────── Blink (inoffiziell) ─────────────────────────

async function fetchBlink(dev, interactive) {
  let s = cacheGet(dev, "session");
  if (!s) {
    let uid = cacheGet(dev, "uid");
    if (!uid) { uid = UUID.string(); cacheSet(dev, "uid", uid); }
    const { body } = await httpJSON("https://rest-prod.immedia-semi.com/api/v5/account/login", {
      method: "POST", allowErrors: true,
      json: { email: need(dev, "email", "E-Mail"), password: need(dev, "password", "Passwort"), unique_id: uid, device_identifier: "Werkstatt Scriptable", client_name: "Werkstatt", reauth: true },
    });
    if (!get(body, "auth.token")) fail(`Blink-Anmeldung fehlgeschlagen: ${get(body, "message") || "Blink hat die Anmeldung evtl. umgestellt"}`);
    s = { token: body.auth.token, account: body.account.account_id, client: body.account.client_id, tier: body.account.tier,
          verified: !(body.account.client_verification_required || body.account.account_verification_required) };
    cacheSet(dev, "session", s);
  }
  const base = `https://rest-${s.tier}.immedia-semi.com`;
  const headers = { TOKEN_AUTH: s.token };
  if (!s.verified) {
    if (!interactive) return { status: "warn", message: "Blink braucht die PIN aus SMS/E-Mail – Skript in der App öffnen.", metrics: [] };
    const pin = await prompt("Blink", "Blink hat dir einen Code per SMS/E-Mail geschickt.", "PIN");
    const r = await httpJSON(`${base}/api/v4/account/${s.account}/client/${s.client}/pin/verify`, { method: "POST", json: { pin }, headers, allowErrors: true });
    if (r.status >= 400) { cacheSet(dev, "session", null); fail("PIN nicht akzeptiert – bitte erneut versuchen."); }
    s.verified = true; cacheSet(dev, "session", s);
  }
  const home = await httpJSON(`${base}/api/v3/accounts/${s.account}/homescreen`, { headers, allowErrors: true });
  if (home.status === 401) { cacheSet(dev, "session", null); fail("Blink-Sitzung abgelaufen – beim nächsten Aktualisieren wird neu angemeldet."); }
  const res = { metrics: [], cameras: [] };
  const nets = {};
  for (const n of get(home.body, "networks") || []) { nets[n.id] = n.name; res.metrics.push(textMetric(n.name, n.armed ? "Scharf" : "Unscharf")); }
  const cams = ["cameras", "owls", "doorbells"].flatMap((k) => get(home.body, k) || []);
  await Promise.all(cams.map(async (c) => {
    let image = null;
    if (c.thumbnail) {
      try { image = (await http(base + c.thumbnail + (c.thumbnail.includes("?") ? "" : ".jpg"), { headers, image: true })).data; } catch (e) {}
    }
    const sub = [nets[c.network_id], c.battery ? `Akku ${c.battery === "ok" ? "OK" : c.battery}` : null].filter(Boolean).join(" · ");
    res.cameras.push({ name: c.name, sub, image, online: c.status !== "offline" });
  }));
  res.cameras.sort((a, b) => a.name.localeCompare(b.name));
  return res;
}

// ───────────────────────── IP-Kamera & JSON ─────────────────────────

async function fetchIPCam(dev) {
  const url = need(dev, "url", "Snapshot-URL");
  const user = setting(dev, "username");
  const headers = user ? { Authorization: "Basic " + Data.fromString(`${user}:${setting(dev, "password")}`).toBase64String() } : {};
  const r = await http(url, { headers, image: true, insecure: true });
  if (!r.data) fail(r.status === 401 ? "Kamera: Zugangsdaten falsch." : "Die URL liefert kein Bild.");
  return { metrics: [], cameras: [{ name: dev.name, image: r.data, online: true, sub: timeOf(new Date()) }] };
}

async function fetchJSON(dev) {
  const { body } = await httpJSON(need(dev, "url", "URL"), { insecure: true });
  const metrics = [];
  for (const line of setting(dev, "mappings").split(/[;\n]/)) {
    const [label, path, unit = "", role] = line.split("|").map((x) => x.trim());
    if (!label || !path) continue;
    const raw = get(body, path);
    if (typeof raw === "boolean") metrics.push(textMetric(label, raw ? "An" : "Aus"));
    else if (num(raw) !== undefined) metrics.push(metric(label, num(raw), unit, role || "info", !!role));
    else metrics.push(textMetric(label, raw === undefined ? "–" : String(raw)));
  }
  if (!metrics.length) fail("Keine Werte zugeordnet.");
  return { metrics };
}

// ───────────────────────── Abfrage aller Geräte ─────────────────────────

const FETCHERS = { shelly: fetchShelly, sma: fetchSMA, tuya: fetchTuya, bambu: fetchBambu, blink: fetchBlink, ipcam: fetchIPCam, json: fetchJSON };

async function fetchAll(devices, interactive) {
  return Promise.all(devices.filter((d) => d.enabled !== false).map(async (dev) => {
    try {
      const r = await FETCHERS[dev.type](dev, interactive);
      return Object.assign({ status: "ok", metrics: [], cameras: [], printers: [] }, r, { dev });
    } catch (e) {
      return { dev, status: "error", message: e instanceof ProviderError ? e.message : `Fehler: ${e.message || e}`, metrics: [], cameras: [], printers: [] };
    }
  }));
}

function summarize(results) {
  const all = results.flatMap((r) => r.metrics);
  const sum = (role) => { const v = all.filter((m) => m.total && m.role === role && num(m.value) !== undefined).map((m) => m.value); return v.length ? v.reduce((a, b) => a + b, 0) : undefined; };
  const hum = all.filter((m) => m.total && m.role === "humidity" && num(m.value) !== undefined).map((m) => m.value);
  return {
    production: sum("production"),
    consumption: sum("consumption"),
    grid: sum("grid"),
    humidity: hum.length ? hum.reduce((a, b) => a + b, 0) / hum.length : undefined,
    printers: results.flatMap((r) => r.printers || []),
    cameras: results.flatMap((r) => r.cameras || []),
    problems: results.filter((r) => r.status === "warn" || r.status === "error"),
  };
}

// ───────────────────────── Widget ─────────────────────────

const C = {
  bg1: new Color("#1c1f26"), bg2: new Color("#111318"), text: Color.white(), dim: new Color("#ffffff", 0.6),
  pv: new Color("#ffb020"), use: new Color("#4aa3ff"), gridIn: new Color("#ff5a5a"), gridOut: new Color("#3ddc84"),
  hum: new Color("#3cc8c8"), print: new Color("#b085ff"), warn: new Color("#ffcc00"),
};

function progressImage(fraction, width, height = 6) {
  const dc = new DrawContext();
  dc.size = new Size(width, height); dc.opaque = false; dc.respectScreenScale = true;
  const bg = new Path(); bg.addRoundedRect(new Rect(0, 0, width, height), height / 2, height / 2);
  dc.addPath(bg); dc.setFillColor(new Color("#ffffff", 0.15)); dc.fillPath();
  const w = Math.max(height, Math.min(1, Math.max(0, fraction)) * width);
  const fg = new Path(); fg.addRoundedRect(new Rect(0, 0, w, height), height / 2, height / 2);
  dc.addPath(fg); dc.setFillColor(C.print); dc.fillPath();
  return dc.getImage();
}

function tile(stack, label, value, color) {
  const t = stack.addStack(); t.layoutVertically();
  const l = t.addText(label); l.font = Font.mediumSystemFont(10); l.textColor = color;
  const v = t.addText(value); v.font = Font.boldRoundedSystemFont(17); v.textColor = C.text; v.minimumScaleFactor = 0.6; v.lineLimit = 1;
  stack.addSpacer();
}

function printerLine(w, p, width) {
  const row = w.addStack(); row.centerAlignContent();
  const icon = row.addImage(SFSymbol.named("printer.fill").image); icon.imageSize = new Size(12, 12); icon.tintColor = C.print;
  row.addSpacer(4);
  let text = `${p.name}: ${p.online ? p.stateText : "Offline"}`;
  if (p.percent !== undefined && ["RUNNING", "PREPARE", "PAUSE"].includes(p.state)) text += ` ${p.percent} %`;
  if (p.remainMin !== undefined) text += ` · fertig ${timeOf(new Date(Date.now() + p.remainMin * 60000))}`;
  const t = row.addText(text); t.font = Font.mediumSystemFont(11); t.textColor = C.text; t.lineLimit = 1; t.minimumScaleFactor = 0.7;
  if (p.percent !== undefined && ["RUNNING", "PREPARE", "PAUSE"].includes(p.state)) {
    w.addSpacer(3);
    w.addImage(progressImage(p.percent / 100, width)).imageSize = new Size(width, 5);
  }
}

async function buildWidget(results, family, param) {
  const s = summarize(results);
  const w = new ListWidget();
  const g = new LinearGradient(); g.colors = [C.bg1, C.bg2]; g.locations = [0, 1]; w.backgroundGradient = g;
  w.setPadding(12, 14, 12, 14);
  w.refreshAfterDate = new Date(Date.now() + 5 * 60000);

  // Kamera-Widget: Parameter „kamera“ oder „kamera:2“
  if (param && param.toLowerCase().startsWith("kamera")) {
    const idx = Math.max(0, (Number(param.split(":")[1]) || 1) - 1);
    const cam = s.cameras.filter((c) => c.image)[idx];
    if (cam) {
      w.backgroundImage = cam.image;
      w.addSpacer();
      const t = w.addText(`${cam.name} · ${timeOf(new Date())}`); t.font = Font.boldSystemFont(11); t.textColor = Color.white();
      t.shadowColor = Color.black(); t.shadowRadius = 3;
    } else {
      w.addText("Kein Kamerabild").textColor = C.dim;
    }
    return w;
  }

  const head = w.addStack(); head.centerAlignContent();
  const title = head.addText("Werkstatt"); title.font = Font.boldSystemFont(13); title.textColor = C.text;
  head.addSpacer();
  if (s.problems.length) {
    const warn = head.addImage(SFSymbol.named("exclamationmark.triangle.fill").image); warn.imageSize = new Size(12, 12); warn.tintColor = C.warn;
    head.addSpacer(4);
  }
  const time = head.addText(timeOf(new Date())); time.font = Font.systemFont(10); time.textColor = C.dim;
  w.addSpacer(8);

  const tiles = [];
  if (s.production !== undefined) tiles.push(["PV", fmt(s.production, "W"), C.pv]);
  if (s.consumption !== undefined) tiles.push(["Verbrauch", fmt(s.consumption, "W"), C.use]);
  if (s.grid !== undefined) tiles.push([s.grid >= 0 ? "Netzbezug" : "Einspeisung", fmt(Math.abs(s.grid), "W"), s.grid >= 0 ? C.gridIn : C.gridOut]);
  if (s.humidity !== undefined) tiles.push(["Luftfeuchte", fmt(s.humidity, "%"), s.humidity > 60 ? C.gridIn : C.hum]);
  const maxTiles = family === "small" ? 2 : 4;
  if (family === "small") {
    for (const [l, v, c] of tiles.slice(0, maxTiles)) { const r = w.addStack(); tile(r, l, v, c); w.addSpacer(4); }
  } else if (tiles.length) {
    const row = w.addStack();
    for (const [l, v, c] of tiles.slice(0, maxTiles)) tile(row, l, v, c);
  }

  const width = family === "small" ? 120 : family === "large" ? 300 : 300;
  const printers = s.printers.slice(0, family === "large" ? 4 : family === "small" ? 1 : 2);
  if (printers.length) {
    w.addSpacer(8);
    for (const p of printers) { printerLine(w, p, width); w.addSpacer(4); }
  }

  if (s.problems.length && family !== "small") {
    w.addSpacer(4);
    for (const r of s.problems.slice(0, family === "large" ? 4 : 1)) {
      const t = w.addText(`⚠︎ ${r.dev.name}: ${r.message || "Fehler"}`);
      t.font = Font.systemFont(10); t.textColor = r.status === "error" ? C.gridIn : C.warn; t.lineLimit = 1;
    }
  }

  if (family === "large") {
    const cam = s.cameras.find((c) => c.image);
    if (cam) {
      w.addSpacer(6);
      const img = w.addImage(cam.image); img.cornerRadius = 10; img.centerAlignImage(); img.imageSize = new Size(300, 120);
      img.applyFillingContentMode();
    }
  }
  w.addSpacer();
  return w;
}

// ───────────────────────── Übersicht in der App (animiertes Dashboard) ─────────────────────────

function dashboardHTML(data) {
  const json = JSON.stringify(data).replace(/</g, "\\u003c");
  return `<!DOCTYPE html><html lang="de"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<style>
:root{--bg:#0b0f14;--card:#141a22;--line:#ffffff14;--ink:#eef3f7;--dim:#8b98a8;--pv:#ffb020;--use:#4aa3ff;--in:#ff5a5a;--out:#3ddc84;--hum:#2fd3c9;--print:#b085ff;--warn:#ffcc00}
*{box-sizing:border-box;min-width:0}
html,body{margin:0;background:var(--bg);color:var(--ink);font:15px/1.45 -apple-system,BlinkMacSystemFont,"SF Pro Text",system-ui,sans-serif;-webkit-font-smoothing:antialiased}
body{padding:calc(env(safe-area-inset-top) + 14px) 14px calc(env(safe-area-inset-bottom) + 28px);background:radial-gradient(120% 60% at 50% -10%,#1b2a3a 0,var(--bg) 60%)}
header{display:flex;align-items:flex-end;justify-content:space-between;margin:4px 4px 14px}
h1{font:800 30px/1 -apple-system,system-ui,sans-serif;margin:0;letter-spacing:-.5px}
.stamp{color:var(--dim);font-size:13px;display:flex;align-items:center;gap:8px}
.live{width:8px;height:8px;border-radius:50%;background:var(--out);box-shadow:0 0 0 0 #3ddc8488;animation:ping 2s infinite}
button{all:unset;cursor:pointer;color:var(--ink);background:#ffffff14;border-radius:999px;padding:8px 14px;font-weight:600;font-size:14px}
button:active{transform:scale(.96)}
.card{background:linear-gradient(180deg,#18202a,#121820);border:1px solid var(--line);border-radius:22px;padding:16px;margin-bottom:14px;opacity:0;transform:translateY(14px);animation:rise .6s cubic-bezier(.2,.8,.2,1) forwards}
.card h2{font-size:13px;font-weight:600;color:var(--dim);margin:0 0 10px;text-transform:none}
.flow svg{width:100%;height:auto;display:block}
.node text{font-size:11px;fill:var(--dim)}
.node .v{font-size:15px;font-weight:700;fill:var(--ink)}
.pipe{fill:none;stroke:#ffffff12;stroke-width:6;stroke-linecap:round}
.dot{r:4}
.grid2{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:14px}
.gauge{display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center}
.gauge svg{width:120px;height:120px}
.gauge .big{font:800 26px/1 -apple-system,system-ui;margin-top:-74px;margin-bottom:52px}
.gauge small{color:var(--dim);margin-top:4px}
.ring-bg{fill:none;stroke:#ffffff12;stroke-width:10}
.ring{fill:none;stroke-width:10;stroke-linecap:round;transform:rotate(-90deg);transform-origin:50% 50%;transition:stroke-dashoffset 1.6s cubic-bezier(.2,.8,.2,1)}
.printer{display:flex;gap:14px;align-items:center;padding:10px 0;border-top:1px solid var(--line)}
.printer:first-of-type{border-top:0;padding-top:0}
.printer svg{width:64px;height:64px;flex:none}
.printer .pct{font-size:13px;font-weight:700;fill:var(--ink)}
.printer b{display:block;font-size:16px}
.printer .s{color:var(--dim);font-size:13px}
.printer.run svg{filter:drop-shadow(0 0 10px #b085ff66);animation:breathe 2.4s ease-in-out infinite}
.badge{display:inline-block;font-size:11px;font-weight:700;padding:2px 8px;border-radius:999px;margin-left:6px;vertical-align:2px}
.alert{display:flex;gap:10px;align-items:center;border-radius:16px;padding:12px 14px;margin-bottom:10px;background:#ffcc0014;border:1px solid #ffcc0040;color:#ffe27a;animation:glow 2.2s ease-in-out infinite}
.alert.err{background:#ff5a5a14;border-color:#ff5a5a44;color:#ff9b9b}
.dev .head{display:flex;justify-content:space-between;align-items:center;gap:10px;margin-bottom:6px}
.dev .head b{font-size:16px}
.dev .msg{color:var(--dim);font-size:13px;margin-bottom:8px}
.dev dl{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:8px 14px;margin:0}
.dev dt{color:var(--dim);font-size:12px}
.dev dd{margin:0;font-weight:600;font-variant-numeric:tabular-nums}
.bar{height:6px;border-radius:3px;background:#ffffff14;overflow:hidden;margin:6px 0 10px}
.bar i{display:block;height:100%;width:0;border-radius:3px;background:linear-gradient(90deg,#7c5cff,var(--print));transition:width 1.6s cubic-bezier(.2,.8,.2,1)}
.cams{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:10px}
.cam{position:relative;border-radius:16px;overflow:hidden;aspect-ratio:16/10;background:#1d2530}
.cam img{width:100%;height:100%;object-fit:cover;display:block;animation:kb 14s ease-in-out infinite alternate}
.cam span{position:absolute;left:0;right:0;bottom:0;padding:18px 10px 8px;font-size:12px;font-weight:600;background:linear-gradient(transparent,#000a)}
.cam .rec{position:absolute;top:8px;left:8px;width:8px;height:8px;border-radius:50%;background:#ff3b30;animation:blink 1.4s infinite}
.empty{color:var(--dim);text-align:center;padding:30px 10px}
@keyframes rise{to{opacity:1;transform:none}}
@keyframes ping{0%{box-shadow:0 0 0 0 #3ddc8488}80%,100%{box-shadow:0 0 0 10px #3ddc8400}}
@keyframes breathe{50%{transform:scale(1.04)}}
@keyframes glow{50%{box-shadow:0 0 18px #ffcc0026}}
@keyframes blink{50%{opacity:.2}}
@keyframes kb{to{transform:scale(1.08) translate(-2%,-1%)}}
@media (prefers-reduced-motion:reduce){*{animation:none!important;transition:none!important}.card{opacity:1;transform:none}}
</style></head><body>
<header><div><div class="stamp"><span class="live"></span><span id="stamp"></span></div><h1>Werkstatt</h1></div><button id="refresh">↻ Aktualisieren</button></header>
<main id="app"></main>
<script>
const esc=s=>String(s==null?"":s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[c]);
const nf=(v,d)=>v.toLocaleString("de-DE",{minimumFractionDigits:d,maximumFractionDigits:d});
const W=v=>v==null?"–":Math.abs(v)>=1000?nf(v/1000,2)+" kW":nf(v,0)+" W";
const COL={ok:"#3ddc84",active:"#b085ff",warn:"#ffcc00",error:"#ff5a5a"};
const LBL={ok:"OK",active:"Aktiv",warn:"Hinweis",error:"Fehler"};
let delay=0;const card=(cls,inner)=>{delay+=70;return '<section class="card '+cls+'" style="animation-delay:'+delay+'ms">'+inner+'</section>'};

function flow(s){
  if(s.production==null&&s.consumption==null&&s.grid==null)return "";
  const pv=s.production||0,use=s.consumption,grid=s.grid;
  const gridCol=grid==null?"#8b98a8":grid>=0?"var(--in)":"var(--out)";
  const lines=[
    {d:"M60 40 C 120 40, 120 110, 170 110",c:"var(--pv)",w:pv,show:pv>5},
    {d:grid!=null&&grid<0?"M190 110 C 240 110, 240 40, 300 40":"M300 40 C 240 40, 240 110, 190 110",c:gridCol,w:Math.abs(grid||0),show:grid!=null&&Math.abs(grid)>5},
    {d:"M180 122 L 180 168",c:"var(--use)",w:use||0,show:(use||0)>5}];
  let dots="";
  lines.forEach((l,i)=>{if(!l.show)return;const dur=Math.max(0.9,4-Math.log10(l.w+1));const n=Math.min(5,1+Math.round(Math.log10(l.w+1)));
    for(let k=0;k<n;k++)dots+='<circle class="dot" r="4" fill="'+l.c+'" opacity=".95"><animateMotion dur="'+dur+'s" begin="'+(k*dur/n)+'s" repeatCount="indefinite" path="'+l.d+'"/></circle>'});
  const node=(x,y,ic,label,val,c)=>'<g class="node"><circle cx="'+x+'" cy="'+y+'" r="22" fill="'+c+'22" stroke="'+c+'" stroke-width="2"/><text x="'+x+'" y="'+(y+6)+'" text-anchor="middle" style="font-size:18px">'+ic+'</text><text x="'+x+'" y="'+(y+40)+'" text-anchor="middle">'+label+'</text><text class="v" x="'+x+'" y="'+(y+57)+'" text-anchor="middle">'+val+'</text></g>';
  return card("flow",'<h2>Energiefluss</h2><svg viewBox="0 0 360 250">'+lines.map(l=>'<path class="pipe" d="'+l.d+'"/>').join("")+dots+
   node(38,40,"☀️","PV",W(s.production),"#ffb020")+node(322,40,"⚡",grid==null?"Netz":grid>=0?"Netzbezug":"Einspeisung",W(grid==null?null:Math.abs(grid)),grid==null?"#8b98a8":grid>=0?"#ff5a5a":"#3ddc84")+
   node(180,110,"🏭","",'',"#eef3f7")+node(180,190,"🔌","Verbrauch",W(use),"#4aa3ff")+'</svg>');
}
function ring(frac,col,size,stroke,label){const r=(size-stroke)/2,c=2*Math.PI*r;
  return '<svg viewBox="0 0 '+size+' '+size+'"><circle class="ring-bg" cx="'+size/2+'" cy="'+size/2+'" r="'+r+'" style="stroke-width:'+stroke+'"/><circle class="ring" data-off="'+(c*(1-Math.max(0,Math.min(1,frac))))+'" cx="'+size/2+'" cy="'+size/2+'" r="'+r+'" stroke="'+col+'" style="stroke-width:'+stroke+';stroke-dasharray:'+c+';stroke-dashoffset:'+c+'"/>'+(label?'<text class="pct" x="50%" y="54%" text-anchor="middle">'+label+'</text>':'')+'</svg>'}
function gauges(s){
  const g=[];
  if(s.humidity!=null){const h=s.humidity,col=h>60?"#ff5a5a":h>50?"#ffb020":"#2fd3c9";
    g.push('<div class="gauge">'+ring(h/100,col,120,10)+'<div class="big">'+nf(h,0)+'%</div><small>Luftfeuchte</small></div>')}
  if(s.production!=null&&s.consumption!=null&&s.consumption>0){const q=Math.min(1,s.production/Math.max(s.consumption,1));
    g.push('<div class="gauge">'+ring(q,"#ffb020",120,10)+'<div class="big">'+nf(q*100,0)+'%</div><small>Eigenversorgung</small></div>')}
  return g.length?card("",'<div class="grid2">'+g.join("")+'</div>'):"";
}
function printers(list){
  if(!list.length)return "";
  return card("",'<h2>Drucker</h2>'+list.map(p=>{const run=["RUNNING","PREPARE"].includes(p.state),pct=p.percent;
    const col=p.state==="FAILED"?"#ff5a5a":p.state==="PAUSE"?"#ffcc00":run?"#b085ff":p.online?"#3ddc84":"#8b98a8";
    const end=p.remainMin!=null?new Date(Date.now()+p.remainMin*60000).toLocaleTimeString("de-DE",{hour:"2-digit",minute:"2-digit"}):null;
    return '<div class="printer'+(run?' run':'')+'">'+ring(pct!=null?pct/100:(p.state==="FINISH"||p.state==="SUCCESS"?1:0),col,64,7,pct!=null?pct+'%':(run?'…':'✓'))+
      '<div><b>'+esc(p.name)+'<span class="badge" style="background:'+col+'22;color:'+col+'">'+esc(p.online?p.stateText:"Offline")+'</span></b>'+
      '<div class="s">'+esc(p.job||p.model||"")+'</div>'+(end?'<div class="s">Fertig ca. '+end+' · noch '+Math.floor(p.remainMin/60)+' h '+Math.round(p.remainMin%60)+' min</div>':'')+'</div></div>'}).join(""));
}
function alerts(devs){return devs.filter(d=>d.status==="warn"||d.status==="error").map(d=>'<div class="alert'+(d.status==="error"?" err":"")+'">'+(d.status==="error"?"⛔️":"⚠️")+'<div><b>'+esc(d.name)+'</b><br>'+esc(d.message||"Fehler")+'</div></div>').join("")}
function devices(devs){return devs.map(d=>card("dev",'<div class="head"><b>'+esc(d.icon||"")+' '+esc(d.name)+'</b><span class="badge" style="background:'+COL[d.status]+'22;color:'+COL[d.status]+'">'+LBL[d.status]+'</span></div>'+
  (d.message?'<div class="msg">'+esc(d.message)+'</div>':'')+(d.progress?'<div class="bar"><i data-w="'+(d.progress.fraction*100)+'%"></i></div><div class="msg">'+esc(d.progress.label)+'</div>':'')+
  '<dl>'+d.metrics.map(m=>'<div><dt>'+esc(m.label)+'</dt><dd>'+esc(m.display)+'</dd></div>').join("")+'</dl>')).join("")}
function cams(list){if(!list.length)return "";return card("",'<h2>Kameras</h2><div class="cams">'+list.map(c=>'<div class="cam">'+(c.img?'<img src="'+c.img+'" alt="">':'')+'<i class="rec"></i><span>'+esc(c.name)+(c.sub?' · '+esc(c.sub):'')+'</span></div>').join("")+'</div>')}

function render(d){
  delay=0;
  document.getElementById("refresh").textContent="↻ Aktualisieren";
  document.getElementById("stamp").textContent="Stand "+d.time;
  const html=alerts(d.devices)+flow(d.summary)+gauges(d.summary)+printers(d.summary.printers)+cams(d.cameras)+devices(d.devices);
  document.getElementById("app").innerHTML=html||'<div class="empty">Noch keine Geräte. Im Menü „Gerät hinzufügen“ wählen.</div>';
  requestAnimationFrame(()=>requestAnimationFrame(()=>{
    document.querySelectorAll(".ring").forEach(r=>r.style.strokeDashoffset=r.dataset.off);
    document.querySelectorAll(".bar i").forEach(b=>b.style.width=b.dataset.w);
  }));
}
document.getElementById("refresh").addEventListener("click",()=>{document.getElementById("refresh").textContent="Lädt …";location.href="werkstatt://refresh"});
render(${json});
</script></body></html>`;
}

const ICONS = { bambu: "🖨", sma: "☀️", shelly: "🔌", tuya: "💧", blink: "📷", ipcam: "📷", json: "📟" };
const sleep = (ms) => new Promise((resolve) => Timer.schedule(ms, false, resolve));

async function overviewData(devices) {
  const results = await fetchAll(devices, true);
  const s = summarize(results);
  const orNull = (v) => (v === undefined ? null : v);
  return {
    time: timeOf(new Date()),
    summary: { production: orNull(s.production), consumption: orNull(s.consumption), grid: orNull(s.grid), humidity: orNull(s.humidity), printers: s.printers },
    // Drucker stehen schon oben; als eigene Karte nur bei Problemen
    devices: results.filter((r) => r.dev.type !== "bambu" || r.status === "error" || r.status === "warn").map((r) => ({
      name: r.dev.name, icon: ICONS[r.dev.type], status: r.status, message: r.message || null, progress: r.progress || null,
      metrics: r.metrics.map((m) => ({ label: m.label, display: display(m) })),
    })),
    cameras: s.cameras.map((c) => ({ name: c.name, sub: c.sub || "", img: c.image ? "data:image/jpeg;base64," + Data.fromJPEG(c.image).toBase64String() : null })),
  };
}

async function showOverview(devices) {
  const wv = new WebView();
  let wantRefresh = false;
  wv.shouldAllowRequest = (req) => {
    if (req.url.startsWith("werkstatt://")) { wantRefresh = true; return false; }
    return true;
  };
  await wv.loadHTML(dashboardHTML(await overviewData(devices)));
  let open = true;
  wv.present(true).then(() => { open = false; });
  // Solange offen: jede Minute oder auf Knopfdruck neu laden
  while (open) {
    for (let i = 0; i < 60 && open && !wantRefresh; i++) await sleep(1000);
    if (!open) break;
    wantRefresh = false;
    const d = await overviewData(devices);
    if (open) await wv.evaluateJavaScript(`render(${JSON.stringify(d).replace(/</g, "\\u003c")})`, false);
  }
}

// ───────────────────────── Einrichtung ─────────────────────────

async function prompt(title, message, placeholder, value = "", secure = false) {
  const a = new Alert(); a.title = title; a.message = message;
  secure ? a.addSecureTextField(placeholder, value) : a.addTextField(placeholder, value);
  a.addAction("OK"); a.addCancelAction("Abbrechen");
  return (await a.present()) === -1 ? null : a.textFieldValue(0).trim();
}

async function choose(title, options, message) {
  const a = new Alert(); a.title = title; if (message) a.message = message;
  options.forEach((o) => a.addAction(o));
  a.addCancelAction("Abbrechen");
  const i = await a.presentSheet();
  return i === -1 ? null : i;
}

async function editDevice(dev) {
  const type = TYPES[dev.type];
  // 1) Auswahlfelder
  for (const f of type.fields.filter((f) => f.choices)) {
    if (f.showIf && setting(dev, f.showIf[0]) !== f.showIf[1]) continue;
    const i = await choose(f.label, f.choices.map(([, l]) => l), `Aktuell: ${(f.choices.find(([v]) => v === setting(dev, f.key)) || [])[1] || "–"}`);
    if (i === null) return null;
    dev.settings[f.key] = f.choices[i][0];
  }
  // 2) Textfelder in einem Formular
  const textFields = type.fields.filter((f) => !f.choices && !(f.showIf && setting(dev, f.showIf[0]) !== f.showIf[1]));
  const a = new Alert();
  a.title = type.title;
  a.message = "Felder ausfüllen. Hilfe steht in der Anleitung.";
  a.addTextField("Name", dev.name);
  for (const f of textFields) {
    f.secret ? a.addSecureTextField(f.label, dev.settings[f.key] || "") : a.addTextField(f.label, dev.settings[f.key] || "");
  }
  a.addAction("Sichern"); a.addCancelAction("Abbrechen");
  if ((await a.present()) === -1) return null;
  dev.name = a.textFieldValue(0).trim() || type.defaultName;
  textFields.forEach((f, i) => { dev.settings[f.key] = a.textFieldValue(i + 1).trim(); });
  // gespeicherte Sitzungen verwerfen, falls Zugangsdaten geändert wurden
  ["sid", "token", "session"].forEach((k) => cacheSet(dev, k, null));
  return dev;
}

async function testDevice(dev) {
  const [r] = await fetchAll([dev], true);
  const a = new Alert();
  a.title = r.status === "error" ? "❌ Verbindung fehlgeschlagen" : "✅ Verbunden";
  const lines = r.metrics.slice(0, 5).map((m) => `${m.label}: ${display(m)}`);
  if (r.cameras.length) lines.push(`${r.cameras.length} Kamera(s)`);
  a.message = [r.message, ...lines].filter(Boolean).join("\n");
  a.addAction("OK");
  await a.present();
}

async function addDevice(devices) {
  const keys = Object.keys(TYPES);
  const i = await choose("Gerät hinzufügen", keys.map((k) => TYPES[k].title));
  if (i === null) return;
  const dev = { id: UUID.string(), type: keys[i], name: TYPES[keys[i]].defaultName, settings: {}, enabled: true };
  if (!(await editDevice(dev))) return;
  devices.push(dev); saveDevices(devices);
  await testDevice(dev);
}

async function manageDevices(devices) {
  if (!devices.length) return addDevice(devices);
  const i = await choose("Geräte", devices.map((d) => `${d.enabled === false ? "⏸ " : ""}${d.name} (${TYPES[d.type].title})`));
  if (i === null) return;
  const dev = devices[i];
  const action = await choose(dev.name, ["Bearbeiten", "Verbindung testen", dev.enabled === false ? "Aktivieren" : "Deaktivieren", "Entfernen"]);
  if (action === 0 && (await editDevice(dev))) { saveDevices(devices); await testDevice(dev); }
  if (action === 1) await testDevice(dev);
  if (action === 2) { dev.enabled = dev.enabled === false; saveDevices(devices); }
  if (action === 3) {
    const ok = await choose(`„${dev.name}“ entfernen?`, ["Entfernen"]);
    if (ok === 0) { ["sid", "token", "session", "uid"].forEach((k) => cacheSet(dev, k, null)); devices.splice(i, 1); saveDevices(devices); }
  }
}

// ───────────────────────── Start ─────────────────────────

async function main() {
  const devices = loadDevices();

  if (config.runsInWidget) {
    const results = await fetchAll(devices, false);
    const w = devices.length ? await buildWidget(results, config.widgetFamily, args.widgetParameter)
      : (() => { const x = new ListWidget(); x.addText("Werkstatt: Skript in Scriptable öffnen und Geräte hinzufügen."); return x; })();
    Script.setWidget(w);
    return Script.complete();
  }

  while (true) {
    const i = await choose(`Werkstatt ${VERSION}`, ["📊 Übersicht", "➕ Gerät hinzufügen", "🛠 Geräte verwalten", "🖼 Widget-Vorschau (mittel)", "🖼 Widget-Vorschau (groß)"],
      `${devices.length} Gerät(e) eingerichtet`);
    if (i === null) break;
    if (i === 0) await showOverview(devices);
    if (i === 1) await addDevice(devices);
    if (i === 2) await manageDevices(devices);
    if (i === 3 || i === 4) {
      const results = await fetchAll(devices, true);
      const w = await buildWidget(results, i === 3 ? "medium" : "large", null);
      i === 3 ? await w.presentMedium() : await w.presentLarge();
    }
  }
  Script.complete();
}

await main();
