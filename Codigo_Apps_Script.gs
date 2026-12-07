/**
 * BACKEND GOOGLE SHEETS / DRIVE - CONTROLE DE PORTÃO 4º BPM
 * Cole em Extensões > Apps Script na planilha Controle_Portao_ESP32_DB
 * Depois clique em Implantar > Nova implantação > App da Web (Acesso: Qualquer pessoa)
 */

const TZ = "America/Sao_Paulo";

function setupSheets() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();

  let shUsers = ss.getSheetByName("Usuarios");
  if (!shUsers) {
    shUsers = ss.insertSheet("Usuarios");
    shUsers.appendRow(["ID", "Nome", "RG", "Senha", "Status", "IsAdmin", "BioID"]);
    shUsers.appendRow(["1", "Sd. Kleber", "00000000", "123", "ATIVO", "TRUE", ""]);
  }

  let shHist = ss.getSheetByName("Historico");
  if (!shHist) {
    shHist = ss.insertSheet("Historico");
    shHist.appendRow(["DataHoraISO", "TextoFormatado", "RG"]);
  }

  let shSched = ss.getSheetByName("Programacao");
  if (!shSched) {
    shSched = ss.insertSheet("Programacao");
    shSched.appendRow(["Slot", "Hora", "Ativo", "Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sab"]);
    shSched.appendRow([1, "06:30", "TRUE", "FALSE", "TRUE", "TRUE", "TRUE", "TRUE", "FALSE", "FALSE"]);
    shSched.appendRow([2, "12:00", "TRUE", "FALSE", "TRUE", "TRUE", "TRUE", "TRUE", "FALSE", "FALSE"]);
    shSched.appendRow([3, "18:00", "TRUE", "FALSE", "TRUE", "TRUE", "TRUE", "TRUE", "FALSE", "FALSE"]);
    shSched.appendRow([4, "22:00", "FALSE", "FALSE", "FALSE", "FALSE", "FALSE", "FALSE", "FALSE", "FALSE"]);
  }

  let shCmd = ss.getSheetByName("Fila_ESP");
  if (!shCmd) {
    shCmd = ss.insertSheet("Fila_ESP");
    shCmd.appendRow(["Pendente", "UltimoDisparo", "Origem"]);
    shCmd.appendRow(["FALSE", "", ""]);
  }
}

function doGet(e) {
  setupSheets();
  const action = (e && e.parameter && e.parameter.action) || "";
  if (action === "pollEsp") {
    return jsonOut(handlePollEsp());
  }
  return jsonOut({ ok: true, status: "API Portao 4BPM Online" });
}

function doPost(e) {
  setupSheets();
  const data = JSON.parse(e.postData.contents || "{}");
  const action = data.action;

  if (action === "register") return jsonOut(handleRegister(data));
  if (action === "login") return jsonOut(handleLogin(data));
  if (action === "loginBio") return jsonOut(handleLoginBio(data));
  if (action === "openGate") return jsonOut(handleOpenGate(data));
  if (action === "getAdminData") return jsonOut(handleGetAdminData(data));
  if (action === "saveAdminData") return jsonOut(handleSaveAdminData(data));

  return jsonOut({ ok: false, message: "Ação inválida" });
}

function handleRegister(d) {
  const sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName("Usuarios");
  const rows = sh.getDataRange().getValues();
  for (let i = 1; i < rows.length; i++) {
    if (String(rows[i][2]).trim() === String(d.rg).trim()) {
      return { ok: false, message: "RG já cadastrado." };
    }
  }
  sh.appendRow([String(Date.now()), d.nome, String(d.rg).trim(), String(d.senha), "PENDENTE", "FALSE", d.bioId || ""]);
  return { ok: true };
}

function handleLogin(d) {
  const sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName("Usuarios");
  const rows = sh.getDataRange().getValues();
  for (let i = 1; i < rows.length; i++) {
    const [id, nome, rg, senha, status, isAdmin, bioId] = rows[i];
    if (String(rg).trim() === String(d.rg).trim() && String(senha) === String(d.senha)) {
      if (String(status) !== "ATIVO") {
        return { ok: false, message: "Usuário com status: " + status };
      }
      return {
        ok: true,
        user: { id: String(id), nome, rg: String(rg), status, isAdmin: String(isAdmin) === "TRUE", bioId },
        history: getLast5History()
      };
    }
  }
  return { ok: false, message: "RG ou senha incorretos." };
}

function handleLoginBio(d) {
  const sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName("Usuarios");
  const rows = sh.getDataRange().getValues();
  for (let i = 1; i < rows.length; i++) {
    const [id, nome, rg, senha, status, isAdmin, bioId] = rows[i];
    if (bioId && String(bioId) === String(d.bioId)) {
      if (String(status) !== "ATIVO") {
        return { ok: false, message: "Usuário com status: " + status };
      }
      return {
        ok: true,
        user: { id: String(id), nome, rg: String(rg), status, isAdmin: String(isAdmin) === "TRUE", bioId },
        history: getLast5History()
      };
    }
  }
  return { ok: false, message: "Digital não encontrada. Entre com RG e senha." };
}

function handleOpenGate(d) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const shHist = ss.getSheetByName("Historico");
  const now = new Date();
  const formatted = d.nome + " - " + Utilities.formatDate(now, TZ, "HH:mm (dd/MM)");
  shHist.insertRowBefore(2);
  shHist.getRange(2, 1, 1, 3).setValues([[now.toISOString(), formatted, d.rg]]);

  const shCmd = ss.getSheetByName("Fila_ESP");
  shCmd.getRange(2, 1, 1, 3).setValues([["TRUE", now.toISOString(), d.nome]]);

  return { ok: true, history: getLast5History() };
}

function getLast5History() {
  const shHist = SpreadsheetApp.getActiveSpreadsheet().getSheetByName("Historico");
  const lastRow = Math.min(shHist.getLastRow(), 6);
  if (lastRow < 2) return [];
  const vals = shHist.getRange(2, 2, lastRow - 1, 1).getValues();
  return vals.map(r => r[0]);
}

function handleGetAdminData(d) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const shUsers = ss.getSheetByName("Usuarios");
  const uRows = shUsers.getDataRange().getValues();
  const users = [];
  for (let i = 1; i < uRows.length; i++) {
    users.push({
      id: String(uRows[i][0]),
      nome: uRows[i][1],
      rg: String(uRows[i][2]),
      senha: String(uRows[i][3]),
      status: uRows[i][4],
      isAdmin: String(uRows[i][5]) === "TRUE",
      bioId: uRows[i][6] || ""
    });
  }

  const shSched = ss.getSheetByName("Programacao");
  const sRows = shSched.getDataRange().getValues();
  const schedules = [];
  for (let i = 1; i < sRows.length; i++) {
    schedules.push({
      hora: String(sRows[i][1]),
      ativo: String(sRows[i][2]) === "TRUE",
      dias: [3,4,5,6,7,8,9].map(c => String(sRows[i][c]) === "TRUE")
    });
  }
  return { ok: true, users, schedules };
}

function handleSaveAdminData(d) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const shUsers = ss.getSheetByName("Usuarios");
  shUsers.clearContents();
  shUsers.appendRow(["ID", "Nome", "RG", "Senha", "Status", "IsAdmin", "BioID"]);
  (d.users || []).forEach(u => {
    shUsers.appendRow([u.id, u.nome, u.rg, u.senha || "123", u.status, u.isAdmin ? "TRUE" : "FALSE", u.bioId || ""]);
  });

  const shSched = ss.getSheetByName("Programacao");
  shSched.clearContents();
  shSched.appendRow(["Slot", "Hora", "Ativo", "Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sab"]);
  (d.schedules || []).forEach((s, idx) => {
    shSched.appendRow([
      idx + 1,
      s.hora,
      s.ativo ? "TRUE" : "FALSE",
      ...s.dias.map(b => b ? "TRUE" : "FALSE")
    ]);
  });

  return { ok: true };
}

function handlePollEsp() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const shCmd = ss.getSheetByName("Fila_ESP");
  const pending = String(shCmd.getRange(2, 1).getValue()) === "TRUE";

  if (pending) {
    shCmd.getRange(2, 1).setValue("FALSE");
    return { open: true, reason: "APP" };
  }

  const now = new Date();
  const hhmm = Utilities.formatDate(now, TZ, "HH:mm");
  const dayIdx = Number(Utilities.formatDate(now, TZ, "u")) % 7;
  const dateKey = Utilities.formatDate(now, TZ, "yyyy-MM-dd HH:mm");

  const shSched = ss.getSheetByName("Programacao");
  const sRows = shSched.getDataRange().getValues();
  const props = PropertiesService.getScriptProperties();

  for (let i = 1; i < sRows.length; i++) {
    const hora = String(sRows[i][1]);
    const ativo = String(sRows[i][2]) === "TRUE";
    const diaOk = String(sRows[i][3 + dayIdx]) === "TRUE";
    if (ativo && diaOk && hora === hhmm) {
      const lastRun = props.getProperty("LAST_AUTO_RUN");
      if (lastRun !== dateKey) {
        props.setProperty("LAST_AUTO_RUN", dateKey);
        const shHist = ss.getSheetByName("Historico");
        const formatted = "Auto (" + hora + ") - " + Utilities.formatDate(now, TZ, "HH:mm (dd/MM)");
        shHist.insertRowBefore(2);
        shHist.getRange(2, 1, 1, 3).setValues([[now.toISOString(), formatted, "AUTO"]]);
        return { open: true, reason: "SCHEDULE" };
      }
    }
  }

  return { open: false };
}

function jsonOut(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
