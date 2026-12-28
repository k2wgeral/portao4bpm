#include <ESP8266WiFi.h>
#include <ESP8266HTTPClient.h>
#include <WiFiClientSecureBearSSL.h>

const char* WIFI_SENHA = "@4bpm99parana";
const char* AP_SSID    = "redeportao4bpm";
const char* AP_PASS    = "abrirportao";

// Substitua pelo seu dominio real na Vercel
const char* VERCEL_BASE_URL = "https://SEU-PROJETO.vercel.app/api/portao";

struct RedeWiFi {
  const char* ssid;
  const char* pass;
};

RedeWiFi REDES[] = {
  { "BLESS_2.4", WIFI_SENHA },
  { "BLESS_TRANSITO", WIFI_SENHA },
  { "INOVA_TESOURARIA", WIFI_SENHA }
};
const int TOTAL_REDES = sizeof(REDES) / sizeof(REDES[0]);

const int LED_PIN = LED_BUILTIN;
const int LED_ON  = LOW;
const int LED_OFF = HIGH;

bool sequenciaAtiva = false;
unsigned long inicioSequencia = 0;

int indiceRedeAtual = 0;
bool apAtivo = false;
String ssidConectadoAtual = "";
bool temInternet = false;

unsigned long ultimoCicloRede = 0;
unsigned long ultimoPoll = 0;
unsigned long falhasSeguidas = 0;
unsigned long reqCount = 0;
long ultimoSeqExecutado = -1;

void iniciarSequenciaPortao(const char* origem) {
  sequenciaAtiva = true;
  inicioSequencia = millis();
  Serial.print(">>> ABRIR PORTAO via ");
  Serial.print(origem);
  Serial.println(" | LED: piscando 5s, depois aceso 10s.");
}

String urlEncode(const String& str) {
  String out = "";
  char buf[4];
  for (size_t i = 0; i < str.length(); i++) {
    char c = str[i];
    if (isalnum((unsigned char)c) || c == '-' || c == '_' || c == '.' || c == '~') {
      out += c;
    } else {
      snprintf(buf, sizeof(buf), "%%%02X", (unsigned char)c);
      out += buf;
    }
  }
  return out;
}

void garantirApReserva() {
  if (!apAtivo) {
    WiFi.softAP(AP_SSID, AP_PASS);
    apAtivo = true;
    Serial.print("[AP RESERVA] Ativo: ");
    Serial.print(AP_SSID);
    Serial.print(" | IP: ");
    Serial.println(WiFi.softAPIP());
  }
}

void tentarProximaRedeSTA() {
  WiFi.mode(WIFI_AP_STA);
  WiFi.setSleepMode(WIFI_NONE_SLEEP);

  RedeWiFi alvo = REDES[indiceRedeAtual];
  Serial.print("[WIFI] Tentando STA: ");
  Serial.println(alvo.ssid);

  WiFi.disconnect();
  WiFi.begin(alvo.ssid, alvo.pass);

  unsigned long t0 = millis();
  while (WiFi.status() != WL_CONNECTED && (millis() - t0 < 7000)) {
    delay(250);
    Serial.print(".");
  }
  Serial.println();

  if (WiFi.status() == WL_CONNECTED) {
    ssidConectadoAtual = WiFi.SSID();
    Serial.print("[WIFI] Conectado em ");
    Serial.print(ssidConectadoAtual);
    Serial.print(" | IP: ");
    Serial.println(WiFi.localIP());
  } else {
    ssidConectadoAtual = "";
    temInternet = false;
    Serial.print("[WIFI] Falha em ");
    Serial.println(alvo.ssid);
    garantirApReserva();
  }

  indiceRedeAtual = (indiceRedeAtual + 1) % TOTAL_REDES;
  ultimoCicloRede = millis();
}

void consultarVercel() {
  if (WiFi.status() != WL_CONNECTED) {
    temInternet = false;
    return;
  }

  String ssidReport = WiFi.SSID();
  if (ssidReport.length() == 0) ssidReport = ssidConectadoAtual;

  reqCount++;
  String url = String(VERCEL_BASE_URL) +
               "?action=pollEsp&ssid=" + urlEncode(ssidReport) +
               "&req=" + String(reqCount) +
               "&t=" + String(millis());

  std::unique_ptr<BearSSL::WiFiClientSecure> client(new BearSSL::WiFiClientSecure);
  client->setInsecure();
  client->setTimeout(10000);

  HTTPClient http;
  http.setTimeout(10000);
  http.setReuse(false);
  http.setFollowRedirects(HTTPC_STRICT_FOLLOW_REDIRECTS);

  if (!http.begin(*client, url)) {
    falhasSeguidas++;
    return;
  }

  int httpCode = http.GET();
  if (httpCode == HTTP_CODE_OK) {
    String payload = http.getString();
    temInternet = true;
    falhasSeguidas = 0;
    ssidConectadoAtual = ssidReport;

    bool appOnline = (payload.indexOf("\"appOnline\":true") != -1);
    bool abrirCmd  = (payload.indexOf("\"open\":true") != -1 || payload.indexOf("\"abrir\":true") != -1);

    long seq = ultimoSeqExecutado;
    int idxSeq = payload.indexOf("\"seq\":");
    if (idxSeq != -1) {
      seq = payload.substring(idxSeq + 6).toInt();
    }

    Serial.print("[VERCEL #");
    Serial.print(reqCount);
    Serial.print("] Rede=");
    Serial.print(ssidConectadoAtual);
    Serial.print(" | APP ONLINE=");
    Serial.print(appOnline ? "SIM" : "NAO");
    Serial.print(" | JSON=");
    Serial.println(payload);

    if (abrirCmd && (idxSeq == -1 || seq != ultimoSeqExecutado)) {
      if (idxSeq != -1) ultimoSeqExecutado = seq;
      iniciarSequenciaPortao("Vercel");
    }
  } else {
    falhasSeguidas++;
    Serial.print("[VERCEL #");
    Serial.print(reqCount);
    Serial.print("] Erro HTTP: ");
    Serial.println(httpCode);
    if (falhasSeguidas >= 2) {
      temInternet = false;
      garantirApReserva();
    }
  }
  http.end();
}

void setup() {
  Serial.begin(115200);
  pinMode(LED_PIN, OUTPUT);
  digitalWrite(LED_PIN, LED_OFF);

  WiFi.mode(WIFI_AP_STA);
  WiFi.persistent(false);
  WiFi.setAutoReconnect(true);
  garantirApReserva();

  tentarProximaRedeSTA();
  consultarVercel();
}

void loop() {
  if (Serial.available() > 0) {
    Serial.readStringUntil('\n');
    iniciarSequenciaPortao("Monitor Serial");
  }

  if (WiFi.status() != WL_CONNECTED || !temInternet) {
    garantirApReserva();
    if (millis() - ultimoCicloRede >= 12000) {
      tentarProximaRedeSTA();
    }
  }

  if (millis() - ultimoPoll >= 3000) {
    ultimoPoll = millis();
    consultarVercel();
  }

  if (sequenciaAtiva) {
    unsigned long decorrido = millis() - inicioSequencia;
    if (decorrido < 5000) {
      digitalWrite(LED_PIN, ((decorrido / 250) % 2 == 0) ? LED_ON : LED_OFF);
    } else if (decorrido < 15000) {
      digitalWrite(LED_PIN, LED_ON);
    } else {
      digitalWrite(LED_PIN, LED_OFF);
      sequenciaAtiva = false;
      Serial.println("[LED] Sequencia finalizada.");
    }
  }
}
