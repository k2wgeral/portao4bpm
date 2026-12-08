/**
 * BACKEND GOOGLE SHEETS / DRIVE - CONTROLE DE PORTÃO 4º BPM (V12)
 * Aba principal: Efetivo_Portao
 * Colunas: ID | Posto_Grad | Nome | Celular_1 | Celular_2 | CPF | Senha | Status | IsAdmin | BioID | Nome_Guerra
 * Regras:
 * - Login por CPF ou Celular (somente números)
 * - Senha padrão: 5 primeiros dígitos do CPF (caso a coluna Senha esteja em branco na planilha)
 * - Pré-cadastro automático: se o usuário já estiver na lista, atualiza os dados e libera (Status = ATIVO)
 */

const TZ = "America/Sao_Paulo";
const ESP_HEARTBEAT_WINDOW_MS = 12000;
const EXTERNAL_ALERT_WINDOW_MS = 30000;

function onlyDigits(val) {
  return String(val || "").replace(/\D/g, "");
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

function normalizeText(val) {
  return String(val || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase()
    .replace(/\s+/g, " ")
    .trim();
}

function getTargetSheet(ss) {
  return ss.getSheetByName("Efetivo_Portao") || ss.getSheetByName("Usuarios");
}

function setupSheets() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();

  let sh = ss.getSheetByName("Efetivo_Portao");
  if (!sh) {
    sh = ss.insertSheet("Efetivo_Portao");
    sh.appendRow(["ID", "Posto_Grad", "Nome", "Celular_1", "Celular_2", "CPF", "Senha", "Status", "IsAdmin", "BioID", "Nome_Guerra"]);
  } else if (sh.getLastColumn() < 11) {
    sh.getRange(1, 11).setValue("Nome_Guerra");
  }

  // Garante pré-cadastro ADM de Kleber William (CPF 05455478907) se ainda não estiver configurado
  const rows = sh.getDataRange().getValues();
  let kleberFound = false;
  for (let i = 1; i < rows.length; i++) {
    const rCpf = onlyDigits(rows[i][5]);
    const rNome = normalizeText(rows[i][2]);
    if (rCpf === "05455478907" || rNome.indexOf("KLEBER WILLIAM") >= 0) {
      kleberFound = true;
      const rowNum = i + 1;
      if (!rCpf) sh.getRange(rowNum, 6).setValue("05455478907");
      if (!String(rows[i][6] || "").trim()) sh.getRange(rowNum, 7).setValue("05455");
      if (String(rows[i][7] || "").trim().toUpperCase() !== "BLOQUEADO") sh.getRange(rowNum, 8).setValue("ATIVO");
      sh.getRange(rowNum, 9).setValue("TRUE");
      if (!String(rows[i][10] || "").trim()) sh.getRange(rowNum, 11).setValue("Sd. Kleber");
      break;
    }
  }
  if (!kleberFound) {
    sh.appendRow(["227", "Soldado", "KLEBER WILLIAM GOMES DE ALMEIDA", "44920000905", "", "05455478907", "05455", "ATIVO", "TRUE", "", "Sd. Kleber"]);
  }

  let shHist = ss.getSheetByName("Historico");
  if (!shHist) {
    shHist = ss.insertSheet("Historico");
    shHist.appendRow(["DataHoraISO", "TextoFormatado", "CPF"]);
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
  if (action === "pollEsp") return jsonOut(handlePollEsp());
  if (action === "espStatus") return jsonOut(handleEspStatus());
  if (action === "externalTrigger") return jsonOut(handleExternalTrigger());
  return jsonOut({ ok: true, status: "API Portao 4BPM V12 Online" });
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
  if (action === "pingEsp") return jsonOut(handleEspStatus());

  return jsonOut({ ok: false, message: "Ação inválida" });
}

function handleEspStatus() {
  const props = PropertiesService.getScriptProperties();
  const lastSeenStr = props.getProperty("ESP_LAST_SEEN");
  const lastSeen = lastSeenStr ? Number(lastSeenStr) : 0;
  const online = lastSeen > 0 && (Date.now() - lastSeen <= ESP_HEARTBEAT_WINDOW_MS);

  const lastExtStr = props.getProperty("LAST_EXTERNAL_AT");
  const lastExt = lastExtStr ? Number(lastExtStr) : 0;
  const externalRecent = lastExt > 0 && (Date.now() - lastExt <= EXTERNAL_ALERT_WINDOW_MS);
  const lastExternalLabel = props.getProperty("LAST_EXTERNAL_LABEL") || "";

  return {
    ok: true,
    online: online,
    lastSeen: lastSeen,
    externalRecent: externalRecent,
    lastExternalLabel: lastExternalLabel,
    history: getLast5History()
  };
}

function handleExternalTrigger() {
  const props = PropertiesService.getScriptProperties();
  props.setProperty("ESP_LAST_SEEN", String(Date.now()));

  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const shHist = ss.getSheetByName("Historico");
  const now = new Date();
  const timeStr = Utilities.formatDate(now, TZ, "HH:mm (dd/MM)");
  const formatted = "Controle Externo - " + timeStr;

  shHist.insertRowBefore(2);
  shHist.getRange(2, 1, 1, 3).setValues([[now.toISOString(), formatted, "EXTERNO_12V"]]);

  props.setProperty("LAST_EXTERNAL_AT", String(Date.now()));
  props.setProperty("LAST_EXTERNAL_LABEL", timeStr);

  return { ok: true, registered: formatted };
}

function handleRegister(d) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sh = getTargetSheet(ss);
  const rows = sh.getDataRange().getValues();

  const cleanCpf = onlyDigits(d.cpf);
  const cleanCel1 = normalizePhone(d.celular);
  const cleanCel2 = normalizePhone(d.celular2);
  const cleanNomeCompleto = normalizeText(d.nomeCompleto || d.nome);

  if (!cleanCpf || cleanCpf.length !== 11) {
    return { ok: false, message: "Informe um CPF válido com 11 números." };
  }

  const finalSenha = String(d.senha || "").trim() || cleanCpf.slice(0, 5);

  for (let i = 1; i < rows.length; i++) {
    const r = rows[i];
    const rowNome = normalizeText(r[2]);
    const rowCel1 = normalizePhone(r[3]);
    const rowCel2 = normalizePhone(r[4]);
    const rowCpf = onlyDigits(r[5]);

    const matchCpf = cleanCpf && rowCpf && rowCpf === cleanCpf;
    const matchCel = (cleanCel1 && ((rowCel1 && rowCel1 === cleanCel1) || (rowCel2 && rowCel2 === cleanCel1))) ||
                     (cleanCel2 && ((rowCel1 && rowCel1 === cleanCel2) || (rowCel2 && rowCel2 === cleanCel2)));
    const matchNome = cleanNomeCompleto && rowNome && rowNome === cleanNomeCompleto;

    if (matchCpf || matchCel || matchNome) {
      const currentStatus = String(r[7] || "").trim().toUpperCase();
      if (currentStatus === "BLOQUEADO") {
        return { ok: false, message: "Este cadastro está BLOQUEADO. Procure um administrador." };
      }

      const rowNum = i + 1;
      const existingId = String(r[0] || rowNum);
      const finalPosto = String(d.postoGrad || r[1] || "");
      const finalNomeCompleto = String(d.nomeCompleto || r[2] || d.nome || "");
      const finalNomeGuerra = String(d.nomeGuerra || r[10] || "");
      const displayNome = finalNomeGuerra || finalNomeCompleto;
      const finalCel1 = onlyDigits(d.celular) || onlyDigits(r[3]);
      const finalCel2 = onlyDigits(d.celular2) || onlyDigits(r[4]);
      const isAdmin = String(r[8] || "").trim().toUpperCase() === "TRUE";
      const finalBio = d.bioId || String(r[9] || "");

      sh.getRange(rowNum, 1).setValue(existingId);
      sh.getRange(rowNum, 2).setValue(finalPosto);
      sh.getRange(rowNum, 3).setValue(finalNomeCompleto);
      sh.getRange(rowNum, 4).setValue(finalCel1);
      if (finalCel2) sh.getRange(rowNum, 5).setValue(finalCel2);
      sh.getRange(rowNum, 6).setValue(cleanCpf);
      sh.getRange(rowNum, 7).setValue(finalSenha);
      sh.getRange(rowNum, 8).setValue("ATIVO");
      if (d.bioId) sh.getRange(rowNum, 10).setValue(String(d.bioId));
      if (finalNomeGuerra) sh.getRange(rowNum, 11).setValue(finalNomeGuerra);

      return {
        ok: true,
        autoApproved: true,
        user: {
          id: existingId,
          postoGrad: finalPosto,
          nome: displayNome,
          nomeCompleto: finalNomeCompleto,
          cpf: cleanCpf,
          celular: finalCel1,
          status: "ATIVO",
          isAdmin: isAdmin,
          bioId: finalBio
        },
        history: getLast5History()
      };
    }
  }

  // Novo usuário não pré-cadastrado: cria como PENDENTE
  const newId = String(Date.now());
  const nomeComp = String(d.nomeCompleto || d.nome || "");
  const nomeG = String(d.nomeGuerra || "");
  sh.appendRow([
    newId,
    d.postoGrad || "",
    nomeComp,
    onlyDigits(d.celular),
    onlyDigits(d.celular2),
    cleanCpf,
    finalSenha,
    "PENDENTE",
    "FALSE",
    d.bioId || "",
    nomeG
  ]);
  return { ok: true, autoApproved: false };
}

function handleLogin(d) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sh = getTargetSheet(ss);
  const rows = sh.getDataRange().getValues();
  const rawUser = onlyDigits(d.usuario || d.cpf || d.celular);
  const phoneNorm = normalizePhone(rawUser);

  if (!rawUser) {
    return { ok: false, message: "Informe CPF ou Celular (somente números)." };
  }

  for (let i = 1; i < rows.length; i++) {
    const r = rows[i];
    const rowCpf = onlyDigits(r[5]);
    const rowCel1 = normalizePhone(r[3]);
    const rowCel2 = normalizePhone(r[4]);

    const matchUser = (rowCpf && rowCpf === rawUser) ||
                      (rowCel1 && (rowCel1 === rawUser || rowCel1 === phoneNorm)) ||
                      (rowCel2 && (rowCel2 === rawUser || rowCel2 === phoneNorm));

    if (matchUser) {
      // Senha efetiva: se a coluna Senha estiver preenchida usa ela; senão usa os 5 primeiros dígitos do CPF
      const explicitSenha = String(r[6] || "").trim();
      const defaultSenha = rowCpf.length >= 5 ? rowCpf.slice(0, 5) : "";
      const validSenha = explicitSenha || defaultSenha;

      if (!validSenha || String(d.senha) !== validSenha) {
        return { ok: false, message: "Senha incorreta." };
      }

      const st = String(r[7] || "").trim().toUpperCase();
      if (st !== "ATIVO") {
        return { ok: false, message: "Usuário com status: " + (st || "PRE_CADASTRO") };
      }

      // Se a senha estava em branco e entrou com a senha padrão, grava na planilha
      if (!explicitSenha && defaultSenha) {
        sh.getRange(i + 1, 7).setValue(defaultSenha);
      }

      const displayNome = String(r[10] || r[2] || "");
      return {
        ok: true,
        user: {
          id: String(r[0] || i),
          postoGrad: String(r[1] || ""),
          nome: displayNome,
          nomeCompleto: String(r[2] || ""),
          cpf: rowCpf,
          celular: onlyDigits(r[3] || r[4] || ""),
          status: st,
          isAdmin: String(r[8] || "").toUpperCase() === "TRUE",
          bioId: String(r[9] || "")
        },
        history: getLast5History()
      };
    }
  }
  return { ok: false, message: "CPF ou Celular não encontrado." };
}

function handleLoginBio(d) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sh = getTargetSheet(ss);
  const rows = sh.getDataRange().getValues();

  for (let i = 1; i < rows.length; i++) {
    const r = rows[i];
    const bioId = String(r[9] || "");
    if (bioId && bioId === String(d.bioId)) {
      const st = String(r[7] || "").trim().toUpperCase();
      if (st !== "ATIVO") {
        return { ok: false, message: "Usuário com status: " + (st || "PRE_CADASTRO") };
      }
      const displayNome = String(r[10] || r[2] || "");
      return {
        ok: true,
        user: {
          id: String(r[0] || i),
          postoGrad: String(r[1] || ""),
          nome: displayNome,
          nomeCompleto: String(r[2] || ""),
          cpf: onlyDigits(r[5]),
          celular: onlyDigits(r[3] || r[4] || ""),
          status: st,
          isAdmin: String(r[8] || "").toUpperCase() === "TRUE",
          bioId: bioId
        },
        history: getLast5History()
      };
    }
  }
  return { ok: false, message: "Digital não encontrada. Entre com CPF/Celular e senha." };
}

function handleOpenGate(d) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const shHist = ss.getSheetByName("Historico");
  const now = new Date();
  const formatted = d.nome + " - " + Utilities.formatDate(now, TZ, "HH:mm (dd/MM)");
  shHist.insertRowBefore(2);
  shHist.getRange(2, 1, 1, 3).setValues([[now.toISOString(), formatted, d.cpf || ""]]);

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

function handleGetAdminData() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sh = getTargetSheet(ss);
  const uRows = sh.getDataRange().getValues();
  const users = [];
  for (let i = 1; i < uRows.length; i++) {
    const r = uRows[i];
    users.push({
      id: String(r[0] || i),
      postoGrad: String(r[1] || ""),
      nome: String(r[10] || r[2] || "(Pré-cadastro)"),
      nomeCompleto: String(r[2] || ""),
      celular: onlyDigits(r[3]),
      celular2: onlyDigits(r[4]),
      cpf: onlyDigits(r[5]),
      senha: String(r[6] || ""),
      status: String(r[7] || "PRE_CADASTRO").toUpperCase(),
      isAdmin: String(r[8] || "").toUpperCase() === "TRUE",
      bioId: String(r[9] || "")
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
  const sh = getTargetSheet(ss);
  sh.clearContents();
  sh.appendRow(["ID", "Posto_Grad", "Nome", "Celular_1", "Celular_2", "CPF", "Senha", "Status", "IsAdmin", "BioID", "Nome_Guerra"]);
  (d.users || []).forEach((u, idx) => {
    sh.appendRow([
      u.id || String(idx + 1),
      u.postoGrad || "",
      u.nomeCompleto || u.nome || "",
      onlyDigits(u.celular),
      onlyDigits(u.celular2),
      onlyDigits(u.cpf),
      u.senha || "",
      u.status || "PRE_CADASTRO",
      u.isAdmin ? "TRUE" : "FALSE",
      u.bioId || "",
      u.nome || ""
    ]);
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
  PropertiesService.getScriptProperties().setProperty("ESP_LAST_SEEN", String(Date.now()));

  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const shCmd = ss.getSheetByName("Fila_ESP");
  const pending = String(shCmd.getRange(2, 1).getValue()) === "TRUE";

  if (pending) {
    shCmd.getRange(2, 1).setValue("FALSE");
    return { open: true, online: true, reason: "APP" };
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
        return { open: true, online: true, reason: "SCHEDULE" };
      }
    }
  }

  return { open: false, online: true };
}

function jsonOut(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
