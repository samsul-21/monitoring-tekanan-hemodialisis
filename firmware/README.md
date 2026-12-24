# Tes Sensor Tekanan XGZP6847A — ESP32-S3 + ADS1220

Membaca **2 sensor** tekanan XGZP6847A lewat ADC 24-bit **ADS1220** dan
**ESP32-S3-DevKitC-1 N16R8** pada PCB `Hemodialisis_N16R8`:

- **VENA** : `XGZP6847A200KPG` → 0–200 kPa → **AIN0**
- **ARTERI** : `XGZP6847A100KPGN` → −100–0 kPa (garis terbalik) → **AIN1**

Keduanya output analog 0.5–4.5 V (supply 5 V). Lalu:

1. **Mode TES** → cek apakah sensor benar-benar berfungsi (Serial Monitor).
2. **Mode GUI** → kirim JSON ke dashboard web (Web Serial) seperti firmware lama.

Semua pin di bawah mengikuti PCB `Hemodialisis_N16R8` dan definisi `PIN_*` di
[src/main.cpp](src/main.cpp).

---

## 1. Rangkaian

### a. ADS1220 → ESP32-S3 (SPI)

| ADS1220           | ESP32-S3 | Keterangan            |
|-------------------|----------|-----------------------|
| CS                | GPIO 10  | chip select           |
| MOSI (DIN)        | GPIO 11  | data ke ADS1220       |
| SCLK              | GPIO 12  | clock SPI             |
| MISO (DOUT)       | GPIO 13  | data dari ADS1220     |
| DRDY              | GPIO 14  | data ready (aktif LOW)|
| VDD / AVDD / DVDD | **3V3**  | power ADS1220         |
| GND / AVSS / DVSS | **GND**  | ground                |

### a2. Aktuator, indikator, dan tombol

| Fungsi | ESP32-S3 | Keterangan |
|---|---|---|
| L298N IN1 / IN2 | GPIO 4 / 5 | arah motor A (pompa) |
| L298N ENA | GPIO 15 | PWM kecepatan pompa |
| L298N IN3 / IN4 / ENB | GPIO 6 / 7 / 16 | kanal B (tidak dipakai, ditahan LOW) |
| Relai daya pompa | GPIO 17 | aktif HIGH, memutus 12 V ke L298N |
| Buzzer | GPIO 18 | alarm |
| LED1 / LED2 / LED3 | GPIO 38 / 39 / 40 | RUN / STANDBY / ALARM |
| Tombol Start-Stop | GPIO 1 | aktif LOW (pull-up internal), header J13 |
| Tombol Emergency | GPIO 2 | aktif LOW, header J13 |
| Tombol Reset | GPIO 21 | aktif LOW, header J13 |
| SDA / SCL (J12) | GPIO 8 / 9 | I2C cadangan (rencana sensor kecepatan AS5600) |

> GPIO 35, 36, dan 37 **jangan dipakai**, karena terhubung ke PSRAM octal pada modul N16R8.

### b. Kedua sensor XGZP6847A (DIP-6) — power 5 V

Tiap sensor pakai 3 pin (sisanya **N/C = dibiarkan terbuka**):

| Pin | Fungsi | Sambung ke             |
|-----|--------|------------------------|
| 3   | Vss    | GND                    |
| 4   | Vdd    | **+5 V** (pin 5V/VIN DevKitC-1) |
| 5   | OUT    | ke pembagi tegangan → AINx |
| 1,2,6 | N/C  | — (jangan disambung)   |

- VENA (200KPG) OUT → divider → **AIN0**
- ARTERI (100KPGN) OUT → divider → **AIN1**

> Keduanya versi **5 V** (output 0.5–4.5 V). DevKitC-1 punya pin **5V** dari USB.

### c. Pembagi tegangan (WAJIB) — 1 per sensor — turunkan 4.5 V agar aman

ADS1220 pakai referensi internal **2.048 V**, jadi output sensor (maks 4.5 V)
**tidak boleh** langsung masuk — bisa merusak input dan pasti terpotong (clipping).

```
VENA  OUT ──[15k]──┬──► AIN0        ARTERI OUT ──[15k]──┬──► AIN1
                 [10k]                                 [10k]
                   └──► GND                              └──► GND
```

- `Vadc    = Vsensor × R2/(R1+R2) = Vsensor × 0.4`
- `Vsensor = Vadc × (R1+R2)/R2    = Vadc × 2.5`
- 4.5 V → **1.80 V** di AINx (aman, di bawah 2.048 V) · 0.5 V → 0.20 V

Pakai resistor **1 % metal film** biar akurat. Kalau nilaimu beda, ganti
`R1_TOP` / `R2_BOTTOM` di [src/main.cpp](src/main.cpp).

### ⚠️ Penting
- **Semua GND jadi satu**: 2 sensor, ADS1220, dan ESP32.
- Sensor di **5 V**, ADS1220 di **3V3** — jangan tertukar.
- Jangan beri tekanan berlebih: vena 200 kPa & arteri −100 kPa itu batas; untuk
  tes cukup tiup/hisap pelan lewat selang.

### Catatan presisi (ADC 24-bit)
1 LSB ADS1220 = `2.048 / 2²³ ≈ 0.244 µV` (≈0.61 µV di sisi sensor setelah divider),
jadi **tegangan** wajar ditampilkan 6 desimal. Tapi **akurasi tekanan** dibatasi
akurasi sensor ±1% span (vena ±2 kPa, arteri ±1 kPa) + toleransi resistor — bukan
oleh ADC. Digit terakhir kPa bergoyang karena noise (sudah diredam median+EWMA).

---

## 2. Cek dulu ADS1220-nya (sebelum pasang sensor)

Biarkan `MODE_GUI 0`, build & upload, buka Serial Monitor (115200):

```bash
pio run -t upload
pio device monitor
```

Harus muncul:

```
Register0 = 0x81 (harus 0x81)
```

- **0x81** → komunikasi ADS1220 OK, lanjut.
- bukan 0x81 → cek kabel SCLK/MISO/MOSI/CS dan power 3V3 **sebelum** lanjut.

---

## 3. Cara tes: apakah sensor benar-benar berfungsi?

Dengan `MODE_GUI 0`, outputnya terbaca manusia:

```
Vadc(V)  Vsensor(V)   P(kPa)   P(mmHg)   status
------------------------------------------------
 0.2010    0.5025     0.006     0.05     OK
```

Lakukan 3 uji ini:

| # | Aksi | Yang HARUS terjadi (sensor sehat) |
|---|------|-----------------------------------|
| **1. Diam (tekanan nol)** | Biarkan sensor terbuka ke udara, jangan disentuh lubangnya | `Vsensor ≈ 0.5 V`, `P ≈ 0 kPa`. Angka stabil, cuma goyang di 2–3 digit terakhir. Ini titik nol (offset). |
| **2. Ditiup / ditekan** | Tiup pelan lubang inlet, atau sambung selang lalu tekan | `Vsensor` **naik** di atas 0.5 V, `P(kPa)` ikut **naik**. Lepas → balik ke ~0.5 V. |
| **3. Hisap (vakum)** | Sedot pelan udara dari inlet | Vena (200KPG): `P` mentok di 0, tidak bisa negatif. Arteri (100KPGN): `P` jadi **negatif**. Sensor arteri harus **dihisap**, karena tiupan membuatnya mentok di 4,5 V (0 kPa). |

**Sensor dinyatakan berfungsi bila:**
- Saat diam `Vsensor` mendekati **0.5 V** (bukan 0 V, bukan nempel 4.5 V).
- Saat ditiup/ditekan nilainya **naik halus & proporsional**, lalu **balik** saat dilepas.
- Nilainya **berulang** (ditiup sama kuat → angka mirip).

**Gejala TIDAK beres (lihat kolom `status`):**

| Yang terlihat | Kemungkinan penyebab |
|---------------|----------------------|
| `Vsensor ≈ 0 V` terus, `? OUT < 0.5V` | OUT/5V/GND belum nyambung, atau pin sensor salah |
| `Vsensor` nempel maksimum / `! mendekati ref` | divider salah/kebalik, atau sensor tak dikasih 5 V penuh |
| Angka **tidak berubah** saat ditiup | lubang inlet tersumbat, sensor rusak, atau OUT tak sampai AIN0 |
| Loncat-loncat liar | GND tidak satu, kabel longgar, atau tiupan terlalu kencang |

### Tes kuantitatif (opsional, lebih meyakinkan)
Titik nol harus `0.5 V`. Kalau mau cek span: beri tekanan yang diketahui
(mis. kolom air **h cm** → `P(kPa) = 0.0981 × h`) lalu bandingkan dengan `P(kPa)`
di layar. Selisih kecil normal; kalau konsisten meleset, sesuaikan `calGain`/`calOffset`
pada definisi `Kanal` di [src/main.cpp](src/main.cpp).

> Memakai varian lain? Ubah `vOutMin`/`vOutMax` dan `pMinKpa`/`pMaxKpa` pada
> definisi `Kanal vena` / `Kanal arteri` di [src/main.cpp](src/main.cpp) sesuai datasheet.

---

## 4. Sambungkan ke GUI (dashboard web)

Setelah yakin sensor beres:

1. Ubah di [src/main.cpp](src/main.cpp): `#define MODE_GUI 1`
2. `pio run -t upload`
3. **TUTUP Serial Monitor** (satu port hanya bisa dipakai satu program).
4. Buka GUI di **Chrome/Edge desktop**, klik **“Hubungkan ESP32”**, pilih port.

Firmware mengirim JSON 10×/detik, cocok dengan parser GUI (`espSerial.ts`):

```json
{"art":-2,"ven":24,"artRaw":-2,"venRaw":25,"rpm":0,"flow":0,"limVen":250,"block":false}
```

- `art` / `ven` = tekanan arteri / vena terfilter (median + EWMA), mmHg.
- `artRaw` / `venRaw` = hasil median sebelum EWMA, mmHg.
- `rpm` / `flow` = 0 selama sensor kecepatan belum dipasang.
- `limVen` = batas alarm vena yang sedang berlaku (diatur GUI dengan `T<mmHg>;`).
- `block` = `true` bila tekanan vena melewati `limVen` (GUI yang menghentikan pompa).
- `pwm` = PWM pompa saat ini (0 bila pompa mati), `pid` = 1 bila kendali PID aktif, `sp` = setpoint PID aktif (mmHg).

**Kendali PID** (bawaan mati): `C<sp>,<Kp>,<Ki>,<Kd>,<PWMmin>,<PWMmax>;` mengatur PWM pompa agar tekanan *arterial* terfilter mengikuti setpoint (10 Hz, *anti-windup*, pompa mulai dari PWM minimum). `c` atau `V<pwm>` mengembalikan ke manual. Alarm, *heartbeat*, dan tombol tetap berlaku.

Perintah `X` mengaktifkan/mematikan **mode rekam mentah**: JSON berhenti, firmware mengirim ±83 baris/detik `D,<ms>,<Vvena>,<Varteri>` (tegangan OUT sensor, 1 konversi per kanal, tanpa median/EWMA). Pengaman *heartbeat* dan tombol tetap aktif. Dipakai untuk merekam data mentah pengujian.

### Lewat WiFi

Selain USB, firmware menyediakan jalur WiFi ([src/net.cpp](src/net.cpp)) dengan data dan perintah yang sama:

1. Saat menyala, ESP mencoba WiFi router yang tersimpan (NVS) selama 10 detik.
2. Gagal atau belum diatur → ESP membuat hotspot **`Hemodialisis-PA`** (password bawaan `hemodialisis`), GUI di **http://192.168.4.1**.
3. Lewat router, GUI di **http://hemodialisis.local** atau IP dari router. Router putus > 20 detik → kembali ke hotspot.

| Perintah | Fungsi |
|---|---|
| `W<ssid>\t<password>\n` | Simpan WiFi router lalu sambung; `W\n` = lupakan |
| `A<password>\n` | Ganti password hotspot (min. 8 karakter) |
| `N` | Kirim `{"net":{"mode":"sta"/"ap","ssid":..,"ip":..,"rssi":..,"clients":..}}` |

GUI tertanam di firmware sebagai [src/gui_files.h](src/gui_files.h) (gzip). Setelah GUI diubah:

```bash
cd ../gui && npm run build
cd ../firmware && python tools/embed_gui.py ../gui/dist
pio run -t upload
```

Partisi memakai `default_16MB.csv` (modul N16R8). Library: ESP32Async `AsyncTCP` dan `ESPAsyncWebServer` (tidak memblok loop pengaman).

---

## 5. Perintah cepat

```bash
pio run              # build
pio run -t upload    # upload ke ESP32-S3
pio device monitor   # lihat output (115200)
```

## Troubleshooting ringkas
- **Register0 ≠ 0x81** → wiring SPI/CS/power 3V3.
- **P tidak bergerak** → cek OUT→divider→AIN0, dan lubang inlet.
- **GUI tak connect** → Serial Monitor masih terbuka, atau bukan Chrome/Edge.
