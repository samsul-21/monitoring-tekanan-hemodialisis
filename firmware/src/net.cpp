/* net.cpp — lihat net.h. Memakai ESPAsyncWebServer (tidak memblok loop):
   callback jaringan berjalan di task lain, jadi perintah dari WiFi hanya
   dimasukkan ke antrean dan dieksekusi di loop() bersama perintah USB. */
#include "net.h"
#include <WiFi.h>
#include <ESPmDNS.h>
#include <Preferences.h>
#include <AsyncTCP.h>
#include <ESPAsyncWebServer.h>
#include "gui_files.h"   // dibuat oleh tools/embed_gui.py dari hasil build GUI

#define NET_HOSTNAME     "hemodialisis"      // → http://hemodialisis.local
#define NET_AP_SSID      "Hemodialisis-PA"
#define NET_AP_PASS_DEF  "hemodialisis"      // ganti lewat perintah A<pass>
#define NET_STA_TIMEOUT  10000               // ms mencoba WiFi tersimpan
#define NET_STA_LOST     20000               // ms putus dari router → hotspot

static AsyncWebServer server(80);
static AsyncWebSocket ws("/ws");
static Preferences pref;
static QueueHandle_t rxQ;

enum NetMode { NM_CONNECTING, NM_STA, NM_AP };
static volatile NetMode mode = NM_AP;
static uint32_t tMulai = 0, tPutus = 0;
static String ssid, pass, apPass;
static volatile bool changed = true;

// ── WiFi ───────────────────────────────────────────────────────────────
static void mulaiMdns() {
  MDNS.end();
  if (MDNS.begin(NET_HOSTNAME)) MDNS.addService("http", "tcp", 80);
}

static void mulaiAP() {
  WiFi.disconnect(true);
  WiFi.mode(WIFI_AP);
  WiFi.softAP(NET_AP_SSID, apPass.c_str());
  WiFi.setSleep(false);
  mode = NM_AP;
  mulaiMdns();
  changed = true;
}

static void mulaiSTA() {
  WiFi.softAPdisconnect(true);
  WiFi.mode(WIFI_STA);
  WiFi.setHostname(NET_HOSTNAME);
  WiFi.begin(ssid.c_str(), pass.c_str());
  WiFi.setSleep(false);              // latensi rendah
  mode = NM_CONNECTING;
  tMulai = millis();
  changed = true;
}

static void mulai() { if (ssid.length()) mulaiSTA(); else mulaiAP(); }

void netSetWifi(const char *s, const char *p) {
  ssid = s; pass = p;
  pref.putString("ssid", ssid);
  pref.putString("pass", pass);
  mulai();
}

bool netSetApPass(const char *p) {
  if (strlen(p) < 8 || strlen(p) > 63) return false;
  apPass = p;
  pref.putString("ap", apPass);
  if (mode == NM_AP) mulaiAP();
  return true;
}

// ── WebSocket ──────────────────────────────────────────────────────────
static void onWs(AsyncWebSocket *, AsyncWebSocketClient *c, AwsEventType t,
                 void *arg, uint8_t *data, size_t len) {
  if (t == WS_EVT_CONNECT) {
    c->setCloseClientOnQueueFull(false);   // antrean penuh → buang pesan, jangan putus
    changed = true;                        // klien baru → umumkan status jaringan
  } else if (t == WS_EVT_DISCONNECT) {
    changed = true;
  } else if (t == WS_EVT_DATA) {
    AwsFrameInfo *f = (AwsFrameInfo *)arg;
    if (f->opcode != WS_TEXT) return;
    for (size_t i = 0; i < len; i++) xQueueSend(rxQ, &data[i], 0);
    if (f->final && f->index + len == f->len) { char eot = 0x04; xQueueSend(rxQ, &eot, 0); }
  }
}

bool netReadByte(char &c) { return xQueueReceive(rxQ, &c, 0) == pdTRUE; }

void netBroadcast(const char *line) {
  if (ws.count() == 0) return;
  for (auto &c : ws.getClients())
    if (c.status() == WS_CONNECTED && c.canSend()) c.text(line);
}

// ── Info ───────────────────────────────────────────────────────────────
static void aman(String &s) { s.replace("\\", "_"); s.replace("\"", "_"); }

void netInfoJson(char *buf, size_t n) {
  const char *m = mode == NM_STA ? "sta" : mode == NM_AP ? "ap" : "connecting";
  String id = mode == NM_AP ? String(NET_AP_SSID) : ssid; aman(id);
  String ip = mode == NM_AP ? WiFi.softAPIP().toString() : WiFi.localIP().toString();
  int rssi = mode == NM_STA ? WiFi.RSSI() : 0;
  snprintf(buf, n,
           "{\"net\":{\"mode\":\"%s\",\"ssid\":\"%s\",\"ip\":\"%s\",\"host\":\"%s.local\","
           "\"rssi\":%d,\"clients\":%u,\"saved\":%s}}",
           m, id.c_str(), ip.c_str(), NET_HOSTNAME, rssi, (unsigned)ws.count(),
           ssid.length() ? "true" : "false");
}

bool netInfoChanged() { bool c = changed; changed = false; return c; }

// ── Setup / loop ───────────────────────────────────────────────────────
void netSetup() {
  rxQ = xQueueCreate(512, 1);
  pref.begin("net", false);
  ssid   = pref.getString("ssid", "");
  pass   = pref.getString("pass", "");
  apPass = pref.getString("ap", NET_AP_PASS_DEF);
  WiFi.persistent(false);

  ws.onEvent(onWs);
  server.addHandler(&ws);
  // File GUI (gzip) tertanam di firmware
  for (size_t i = 0; i < GUI_FILES_N; i++) {
    const GuiFile *f = &GUI_FILES[i];
    auto kirim = [f](AsyncWebServerRequest *r) {
      AsyncWebServerResponse *res = r->beginResponse(200, f->mime, f->data, f->len);
      res->addHeader("Content-Encoding", "gzip");
      res->addHeader("Cache-Control", f->immutable ? "max-age=31536000" : "no-cache");
      r->send(res);
    };
    server.on(f->path, HTTP_GET, kirim);
    if (strcmp(f->path, "/index.html") == 0) server.on("/", HTTP_GET, kirim);
  }
  server.onNotFound([](AsyncWebServerRequest *r) { r->redirect("/"); });

  mulai();
  server.begin();
}

void netLoop() {
  if (mode == NM_CONNECTING) {
    if (WiFi.status() == WL_CONNECTED) {
      mode = NM_STA; tPutus = 0; mulaiMdns(); changed = true;
    } else if (millis() - tMulai > NET_STA_TIMEOUT) {
      mulaiAP();                                   // WiFi tersimpan tidak ada → hotspot
    }
  } else if (mode == NM_STA) {
    if (WiFi.status() != WL_CONNECTED) {
      if (!tPutus) tPutus = millis();
      else if (millis() - tPutus > NET_STA_LOST) mulaiAP();
    } else tPutus = 0;
  }
  static uint32_t tBersih = 0;
  if (millis() - tBersih > 1000) { tBersih = millis(); ws.cleanupClients(); }
}
