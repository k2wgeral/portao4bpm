/*
 * FIRMWARE ESP32 - CONTROLE DE PORTÃO 4º BPM (V12)
 */
#include <WiFi.h>
#include <WiFiMulti.h>
#include <HTTPClient.h>
#include <WiFiClientSecure.h>

WiFiMulti wifiMulti;

const char* BASE_URL = "https://script.google.com/macros/s/AKfycbzi_JyaVrgb9hN_wVG3jwrD_s4lZ9wfJ7Mf7mBsC5aJBUOzpbq9o0nEwWXfg1iMC6Y5xg/exec";
const char* POLL_URL = "https://script.google.com/macros/s/AKfycbzi_JyaVrgb9hN_wVG3jwrD_s4lZ9wfJ7Mf7mBsC5aJBUOzpbq9o0nEwWXfg1iMC6Y5xg/exec?action=pollEsp";
const char* EXTERNAL_URL = "https://script.google.com/macros/s/AKfycbzi_JyaVrgb9hN_wVG3jwrD_s4lZ9wfJ7Mf7mBsC5aJBUOzpbq9o0nEwWXfg1iMC6Y5xg/exec?action=externalTrigger";

const int RELAY_PIN = 23;
const int BUTTON_PIN = 18;
const int EXT_12V_SENSE_PIN = 19;
const bool RELAY_ACTIVE_LOW = true;

unsigned long lastPollTime = 0;
const unsigned long POLL_INTERVAL = 2500;

unsigned long lastExternalReport = 0;
const unsigned long EXTERNAL_COOLDOWN = 6000;
bool ignoreSelfTrigger = false;
unsigned long selfTriggerUntil = 0;

void acionarRele() {
  ignoreSelfTrigger = true;
  selfTriggerUntil = millis() + 3000;

  digitalWrite(RELAY_PIN, RELAY_ACTIVE_LOW ? LOW : HIGH);
  delay(800);
  digitalWrite(RELAY_PIN, RELAY_ACTIVE_LOW ? HIGH : LOW);
}

void notificarAcionamentoExterno() {
  if (wifiMulti.run() != WL_CONNECTED) return;

  WiFiClientSecure client;
  client.setInsecure();
  HTTPClient http;
  http.setFollowRedirects(HTTPC_STRICT_FOLLOW_REDIRECTS);
  http.setTimeout(5000);

  if (http.begin(client, EXTERNAL_URL)) {
    int code = http.GET();
    Serial.println("Acionamento externo 12V enviado ao app! HTTP: " + String(code));
    http.end();
  }
}

void setup() {
  Serial.begin(115200);

  pinMode(RELAY_PIN, OUTPUT);
  digitalWrite(RELAY_PIN, RELAY_ACTIVE_LOW ? HIGH : LOW);

  pinMode(BUTTON_PIN, INPUT_PULLUP);
  pinMode(EXT_12V_SENSE_PIN, INPUT_PULLUP);

  wifiMulti.addAP("REDE_WIFI_PRINCIPAL", "SENHA_PRINCIPAL");
  wifiMulti.addAP("REDE_WIFI_RESERVA_1", "SENHA_RESERVA_1");
  wifiMulti.addAP("REDE_WIFI_RESERVA_2", "SENHA_RESERVA_2");

  Serial.print("Conectando ao melhor Wi-Fi");
  while (wifiMulti.run() != WL_CONNECTED) {
    delay(500);
    Serial.print(".");
  }
  Serial.println("\nConectado em: " + WiFi.SSID());
}

void loop() {
  if (ignoreSelfTrigger && millis() > selfTriggerUntil) {
    ignoreSelfTrigger = false;
  }

  if (digitalRead(BUTTON_PIN) == LOW) {
    delay(50);
    if (digitalRead(BUTTON_PIN) == LOW) {
      Serial.println("Botão físico local pressionado!");
      acionarRele();
      while (digitalRead(BUTTON_PIN) == LOW) delay(10);
    }
  }

  if (!ignoreSelfTrigger && digitalRead(EXT_12V_SENSE_PIN) == LOW) {
    delay(60);
    if (digitalRead(EXT_12V_SENSE_PIN) == LOW && (millis() - lastExternalReport > EXTERNAL_COOLDOWN)) {
      lastExternalReport = millis();
      Serial.println("Pulso externo 12V detectado! Avisando aplicativo...");
      notificarAcionamentoExterno();
    }
  }

  if (wifiMulti.run() == WL_CONNECTED) {
    if (millis() - lastPollTime >= POLL_INTERVAL) {
      lastPollTime = millis();

      WiFiClientSecure client;
      client.setInsecure();
      HTTPClient http;
      http.setFollowRedirects(HTTPC_STRICT_FOLLOW_REDIRECTS);
      http.setTimeout(5000);

      if (http.begin(client, POLL_URL)) {
        int code = http.GET();
        if (code == 200) {
          String payload = http.getString();
          if (payload.indexOf("\"open\":true") >= 0) {
            Serial.println("Comando recebido do App/Agendamento!");
            acionarRele();
          }
        }
        http.end();
      }
    }
  } else {
    delay(1000);
  }
}
