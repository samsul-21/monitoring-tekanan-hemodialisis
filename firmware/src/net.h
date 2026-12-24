/* net.h — Jalur WiFi (WebSocket + web server GUI) di samping USB/UART.

   Mode gabungan:
     1. Bila ada WiFi tersimpan (perintah W), ESP mencoba bergabung (STA)
        selama NET_STA_TIMEOUT. Berhasil → GUI di http://hemodialisis.local
        atau IP dari router.
     2. Gagal / belum diatur → ESP membuat hotspot sendiri (AP)
        "Hemodialisis-PA", GUI di http://192.168.4.1.
     3. STA terputus lebih dari NET_STA_LOST → pindah ke hotspot sendiri.

   Data & perintah sama persis dengan jalur USB (JSON per baris; perintah
   1/0, K/k, V, H, T, X, ...). Pengaman heartbeat tetap berlaku: WiFi putus
   > 3 dtk saat pompa jalan → pompa berhenti. */
#pragma once
#include <Arduino.h>

void netSetup();
void netLoop();
/** Kirim satu baris (tanpa '\n') ke semua klien WebSocket. Tidak pernah
 *  memblok: bila antrean klien penuh, baris dibuang untuk klien itu. */
void netBroadcast(const char *line);
/** Ambil satu byte perintah dari klien WiFi. Byte 0x04 = akhir pesan. */
bool netReadByte(char &c);
/** Simpan WiFi (ssid kosong = lupakan → hotspot sendiri) lalu sambung ulang. */
void netSetWifi(const char *ssid, const char *pass);
/** Ganti password hotspot ESP (min. 8 karakter). */
bool netSetApPass(const char *pass);
/** Tulis status jaringan sebagai JSON {"net":{...}} ke buf. */
void netInfoJson(char *buf, size_t n);
/** true sekali setiap kali status jaringan berubah (untuk diumumkan). */
bool netInfoChanged();
