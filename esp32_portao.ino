/*
 * FIRMWARE ESP32 - ACIONAMENTO DE PORTÃO (PULSO 0.8s)
 * Conecta no Wi-Fi e consulta o Web App do Google Apps Script
 */
#include <WiFi.h>
#include <HTTPClient.h>
#include <WiFiClientSecure.h>

const char* WIFI_SSID = "SUA_REDE_WIFI";
const char* WIFI_PASS = "SUA_SENHA_WIFI";
const char* WEBAPP_URL = "https://script.google.com/macros/s/SEU_ID_AQUI/exec?action=pollEsp";

const int RELAY_PIN = 23;
const bool RELAY_ACTIVE_LOW = true;

void acionarRele() {
  digitalWrite(RELAY_PIN, RELAY_ACTIVE_LOW ? LOW : HIGH);
  delay(800);
  digitalWrite(RELAY_PIN, RELAY_ACTIVE_LOW ? HIGH : LOW);
}

void setup() {
  Serial.begin(115200);
  pinMode(RELAY_PIN, OUTPUT);
  digitalWrite(RELAY_PIN, RELAY_ACTIVE_LOW ? HIGH : LOW);

  WiFi.begin(WIFI_SSID, WIFI_PASS);
  Serial.print("Conectando Wi-Fi");
  while (WiFi.status() != WL_CONNECTED) {
    delay(500);
    Serial.print(".");
  }
  Serial.println("\nWi-Fi conectado!");
}

void loop() {
  if (WiFi.status() == WL_CONNECTED) {
    WiFiClientSecure client;
    client.setInsecure();
    HTTPClient http;
    http.setFollowRedirects(HTTPC_STRICT_FOLLOW_REDIRECTS);

    if (http.begin(client, WEBAPP_URL)) {
      int code = http.GET();
      if (code == 200) {
        String payload = http.getString();
        if (payload.indexOf("\"open\":true") >= 0) {
          Serial.println("Comando recebido! Acionando portão...");
          acionarRele();
        }
      }
      http.end();
    }
  }
  delay(2000);
}
