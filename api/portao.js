const MASTER_CPF = "05455478907";
const ESP_WINDOW_MS = 18000;
const APP_WINDOW_MS = 20000;

const store = globalThis.__PORTAO_4BPM_STORE__ || {
  espLastSeen: 0,
  espSsid: "",
  appLastSeen: 0,
  appUser: "",
  pendingOpen: false,
  lastSeq: 0,
  history: [],
  users: [
    {
      id: "227",
      postoGrad: "Soldado",
      nome: "Sd. Kleber",
      nomeCompleto: "KLEBER WILLIAM GOMES DE ALMEIDA",
      cpf: MASTER_CPF,
      celular: "44920000905",
      senha: "05455",
      status: "ATIVO",
      isAdmin: true,
      isMaster: true,
      role: "ADM_MASTER"
    }
  ]
};
globalThis.__PORTAO_4BPM_STORE__ = store;

function onlyDigits(v) {
  return String(v || "").replace(/\D/g, "");
}

function formatNowLog(nome) {
  const now = new Date();
  const parts = new Intl.DateTimeFormat("pt-BR", {
    timeZone: "America/Sao_Paulo",
    hour: "2-digit",
    minute: "2-digit",
    day: "2-digit",
    month: "2-digit"
  }).formatToParts(now);
  const map = Object.fromEntries(parts.map(p => [p.type, p.value]));
  return `${nome} - ${map.hour}:${map.minute} (${map.day}/${map.month})`;
}

export default async function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET,POST,OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  if (req.method === "OPTIONS") return res.status(200).end();

  const urlObj = new URL(req.url, "http://localhost");
  const action = String(req.query?.action || urlObj.searchParams.get("action") || "");
  let payload = {};

  if (req.query?.payload) {
    try { payload = JSON.parse(req.query.payload); } catch (_) {}
  }
  if (req.method === "POST" && req.body) {
    payload = { ...payload, ...(typeof req.body === "string" ? JSON.parse(req.body) : req.body) };
  }

  const now = Date.now();

  if (action === "login") {
    const rawUser = onlyDigits(payload.usuario || payload.cpf || payload.celular);
    const senha = String(payload.senha || "").trim();
    const found = store.users.find(u => onlyDigits(u.cpf) === rawUser || onlyDigits(u.celular) === rawUser);
    const expected = found ? (found.senha || onlyDigits(found.cpf).slice(0, 5)) : (rawUser === MASTER_CPF ? "05455" : "");

    if (!rawUser || !senha || senha !== expected) {
      return res.status(200).json({ ok: false, message: "Usuário ou senha incorretos." });
    }

    const user = found || {
      id: "227",
      postoGrad: "Soldado",
      nome: "Sd. Kleber",
      nomeCompleto: "KLEBER WILLIAM GOMES DE ALMEIDA",
      cpf: MASTER_CPF,
      celular: "44920000905",
      status: "ATIVO",
      isAdmin: true,
      isMaster: true,
      role: "ADM_MASTER"
    };

    store.appLastSeen = now;
    store.appUser = user.nome;
    return res.status(200).json({ ok: true, user, history: store.history.slice(0, 10) });
  }

  if (action === "appHeartbeat") {
    store.appLastSeen = now;
    store.appUser = String(payload.nome || "App").trim();
    return res.status(200).json({ ok: true, appOnline: true, user: store.appUser });
  }

  if (action === "openGate") {
    const nome = String(payload.nome || store.appUser || "Usuário").trim();
    const seq = Number(payload.cmdId || now);
    store.lastSeq = seq;
    store.pendingOpen = true;
    store.history.unshift(formatNowLog(nome));
    store.history = store.history.slice(0, 10);
    return res.status(200).json({ ok: true, cmdId: seq, history: store.history.slice(0, 10) });
  }

  if (action === "espStatus" || action === "pingEsp") {
    const online = store.espLastSeen > 0 && (now - store.espLastSeen <= ESP_WINDOW_MS);
    const appOnline = store.appLastSeen > 0 && (now - store.appLastSeen <= APP_WINDOW_MS);
    return res.status(200).json({
      ok: true,
      online,
      appOnline,
      ssid: store.espSsid,
      wifi: store.espSsid,
      lastSeen: store.espLastSeen,
      history: store.history.slice(0, 10)
    });
  }

  if (action === "pollEsp" || action === "pollGate") {
    store.espLastSeen = now;
    const ssid = String(req.query?.ssid || urlObj.searchParams.get("ssid") || payload.ssid || store.espSsid || "").trim();
    if (ssid) store.espSsid = ssid;

    const appOnline = store.appLastSeen > 0 && (now - store.appLastSeen <= APP_WINDOW_MS);
    const abrir = store.pendingOpen;
    if (abrir) store.pendingOpen = false;

    return res.status(200).json({
      ok: true,
      open: abrir,
      abrir,
      seq: store.lastSeq || now,
      online: true,
      appOnline,
      ssid: store.espSsid,
      wifi: store.espSsid,
      reason: abrir ? "APP" : "IDLE"
    });
  }

  return res.status(200).json({ ok: true, status: "API Portao 4BPM Vercel Online" });
}
