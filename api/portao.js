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
  schedules: [
    { hora: "06:30", ativo: true, dias: [false, true, true, true, true, false, false] },
    { hora: "12:00", ativo: true, dias: [false, true, true, true, true, false, false] },
    { hora: "18:00", ativo: true, dias: [false, true, true, true, true, false, false] },
    { hora: "22:00", ativo: false, dias: [false, false, false, false, false, false, false] }
  ],
  users: [
    {
      id: "227",
      postoGrad: "Soldado",
      nome: "Sd. Kleber",
      nomeGuerra: "Sd. Kleber",
      nomeCompleto: "KLEBER WILLIAM GOMES DE ALMEIDA",
      cpf: MASTER_CPF,
      celular: "44920000905",
      senha: "05455",
      status: "ATIVO",
      isAdmin: true,
      isMaster: true,
      role: "ADM_MASTER",
      bioId: ""
    }
  ]
};
globalThis.__PORTAO_4BPM_STORE__ = store;

function onlyDigits(v) {
  return String(v || "").replace(/\D/g, "");
}

function normalizePhone(val) {
  let d = onlyDigits(val);
  if (d.length === 12 && d.startsWith("0")) d = d.slice(1);
  if (d.length === 8 && ["7", "8", "9"].includes(d[0])) d = "449" + d;
  else if (d.length === 9 && d[0] === "9") d = "44" + d;
  else if (d.length === 10) {
    const ddd = d.slice(0, 2);
    const loc = d.slice(2);
    if (["7", "8", "9"].includes(loc[0])) d = ddd + "9" + loc;
  }
  return d;
}

function normalizeName(v) {
  return String(v || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase()
    .replace(/\s+/g, " ")
    .trim();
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
  res.setHeader("Cache-Control", "no-store");
  if (req.method === "OPTIONS") return res.status(200).end();

  const urlObj = new URL(req.url, "http://localhost");
  const action = String(req.query?.action || urlObj.searchParams.get("action") || "");
  let payload = {};

  if (req.query?.payload) {
    try { payload = JSON.parse(req.query.payload); } catch (_) {}
  }
  if (req.method === "POST" && req.body) {
    const bodyObj = typeof req.body === "string" ? JSON.parse(req.body) : req.body;
    payload = { ...payload, ...bodyObj };
  }

  const now = Date.now();

  if (action === "login") {
    const rawUser = onlyDigits(payload.usuario || payload.cpf || payload.celular);
    const phoneNorm = normalizePhone(rawUser);
    const senha = String(payload.senha || "").trim();

    const found = store.users.find(u => {
      const uCpf = onlyDigits(u.cpf);
      const uCel = normalizePhone(u.celular);
      return (rawUser && uCpf === rawUser) || (phoneNorm && uCel === phoneNorm);
    });

    const expected = found
      ? (String(found.senha || "").trim() || onlyDigits(found.cpf).slice(0, 5))
      : (rawUser === MASTER_CPF ? "05455" : "");

    if (!rawUser || !senha || senha !== expected) {
      return res.status(200).json({ ok: false, message: "Usuário ou senha incorretos." });
    }

    const user = found || {
      id: "227",
      postoGrad: "Soldado",
      nome: "Sd. Kleber",
      nomeGuerra: "Sd. Kleber",
      nomeCompleto: "KLEBER WILLIAM GOMES DE ALMEIDA",
      cpf: MASTER_CPF,
      celular: "44920000905",
      senha: "05455",
      status: "ATIVO",
      isAdmin: true,
      isMaster: true,
      role: "ADM_MASTER",
      bioId: ""
    };

    if (String(user.status || "").toUpperCase() !== "ATIVO") {
      return res.status(200).json({ ok: false, message: `Usuário com status: ${user.status}` });
    }

    store.appLastSeen = now;
    store.appUser = user.nome;
    return res.status(200).json({ ok: true, user, history: store.history.slice(0, 10) });
  }

  if (action === "loginBio") {
    const bioId = String(payload.bioId || "").trim();
    const found = store.users.find(u => u.bioId && u.bioId === bioId);
    if (!found) return res.status(200).json({ ok: false, message: "Digital não encontrada." });
    if (String(found.status || "").toUpperCase() !== "ATIVO") {
      return res.status(200).json({ ok: false, message: `Usuário com status: ${found.status}` });
    }
    store.appLastSeen = now;
    store.appUser = found.nome;
    return res.status(200).json({ ok: true, user: found, history: store.history.slice(0, 10) });
  }

  if (action === "register") {
    const cleanCpf = onlyDigits(payload.cpf);
    const cleanCel1 = normalizePhone(payload.celular);
    const cleanNome = normalizeName(payload.nomeCompleto || payload.nome);
    if (!cleanCpf || cleanCpf.length !== 11) {
      return res.status(200).json({ ok: false, message: "Informe um CPF válido com 11 números." });
    }
    const senha = String(payload.senha || "").trim() || cleanCpf.slice(0, 5);
    const displayNome = String(payload.nomeGuerra || payload.nomeCompleto || payload.nome || "").trim();

    const idx = store.users.findIndex(u =>
      onlyDigits(u.cpf) === cleanCpf ||
      (cleanCel1 && normalizePhone(u.celular) === cleanCel1) ||
      (cleanNome && normalizeName(u.nomeCompleto) === cleanNome)
    );

    if (idx >= 0) {
      const existing = store.users[idx];
      if (String(existing.status || "").toUpperCase() === "BLOQUEADO") {
        return res.status(200).json({ ok: false, message: "Este cadastro está BLOQUEADO." });
      }
      const isMaster = cleanCpf === MASTER_CPF;
      existing.postoGrad = payload.postoGrad || existing.postoGrad || "Soldado";
      existing.nomeCompleto = payload.nomeCompleto || existing.nomeCompleto;
      existing.nomeGuerra = payload.nomeGuerra || existing.nomeGuerra || displayNome;
      existing.nome = displayNome;
      existing.cpf = cleanCpf;
      existing.celular = onlyDigits(payload.celular) || existing.celular;
      if (payload.celular2) existing.celular2 = onlyDigits(payload.celular2);
      existing.senha = senha;
      if (payload.bioId) existing.bioId = payload.bioId;
      existing.status = "ATIVO";
      if (isMaster) {
        existing.isAdmin = true;
        existing.isMaster = true;
        existing.role = "ADM_MASTER";
      }
      store.appLastSeen = now;
      store.appUser = existing.nome;
      return res.status(200).json({ ok: true, autoApproved: true, user: existing, history: store.history.slice(0, 10) });
    }

    const newUser = {
      id: String(Date.now()),
      postoGrad: payload.postoGrad || "",
      nomeGuerra: payload.nomeGuerra || "",
      nome: displayNome,
      nomeCompleto: payload.nomeCompleto || displayNome,
      cpf: cleanCpf,
      celular: onlyDigits(payload.celular),
      celular2: onlyDigits(payload.celular2),
      senha,
      status: "PENDENTE",
      isAdmin: false,
      isMaster: false,
      role: "USER",
      bioId: payload.bioId || ""
    };
    store.users.push(newUser);
    return res.status(200).json({ ok: true, autoApproved: false });
  }

  if (action === "getAdminData") {
    return res.status(200).json({ ok: true, users: store.users, schedules: store.schedules });
  }

  if (action === "saveAdminData") {
    const callerIsMaster = onlyDigits(payload.adminCpf) === MASTER_CPF;
    if (Array.isArray(payload.users)) {
      store.users = payload.users.map((u, idx) => {
        const uCpf = onlyDigits(u.cpf);
        const isMasterRow = uCpf === MASTER_CPF;
        return {
          ...u,
          id: u.id || String(idx + 1),
          cpf: uCpf,
          status: isMasterRow ? "ATIVO" : (u.status || "PENDENTE"),
          isAdmin: isMasterRow ? true : (callerIsMaster ? Boolean(u.isAdmin) : Boolean(u.isAdmin)),
          isMaster: isMasterRow,
          role: isMasterRow ? "ADM_MASTER" : (u.isAdmin ? "ADM" : "USER")
        };
      });
    }
    if (callerIsMaster && Array.isArray(payload.schedules)) {
      store.schedules = payload.schedules;
    }
    return res.status(200).json({ ok: true });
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
