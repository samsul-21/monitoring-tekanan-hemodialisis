# Tes Sensor Tekanan XGZP6847A — ESP32-S3 + ADS1220

Membaca **2 sensor** tekanan XGZP6847A lewat ADC 24-bit **ADS1220** dan
**ESP32-S3 WROOM-1**:

- **VENA** : `XGZP6847A200KPG` → 0–200 kPa → **AIN0**
- **ARTERI** : `XGZP6847A100KPGN` → −100–0 kPa (garis terbalik) → **AIN1**

Keduanya output analog 0.5–4.5 V (supply 5 V). Lalu:

1. **Mode TES** → cek apakah sensor benar-benar berfungsi (Serial Monitor).
2. **Mode GUI** → kirim JSON ke dashboard web (Web Serial) seperti firmware lama.

Pin SPI ADS1220 **sama persis** dengan project `battery-monitor-ads1220`, jadi
kalau board ADS1220-mu sudah terpasang, kamu tinggal menambah sensor + divider.

---

## 1. Rangkaian

### a. ADS1220 → ESP32-S3 (SPI) — sama seperti project baterai

| ADS1220           | ESP32-S3 | Keterangan            |
|-------------------|----------|-----------------------|
| SCLK              | GPIO 4   | clock SPI             |
| MISO (DOUT)       | GPIO 5   | data dari ADS1220     |
| MOSI (DIN)        | GPIO 6   | data ke ADS1220       |
| DRDY              | GPIO 8   | data ready (aktif LOW)|
| CS                | GPIO 7   | chip select           |
| VDD / AVDD / DVDD | **3V3**  | power ADS1220         |
| GND / AVSS / DVSS | **GND**  | ground                |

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
| **3. Hisap (vakum)** | Sedot pelan udara dari inlet | Untuk varian gauge 0–10 kPa, `P` mentok di 0 (tak bisa negatif). Untuk varian `...PN` (bipolar) `P` jadi **negatif**. |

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
di layar. Selisih kecil normal; kalau konsisten meleset, sesuaikan `CAL_GAIN`/`CAL_OFFSET`.

> Varianmu bukan 0–10 kPa? Ubah `P_MAX_KPA` (dan `P_MIN_KPA`) di
> [src/main.cpp](src/main.cpp) sesuai tabel datasheet XGZP6847A.

---

## 4. Sambungkan ke GUI (dashboard web)

Setelah yakin sensor beres:

1. Ubah di [src/main.cpp](src/main.cpp): `#define MODE_GUI 1`
2. `pio run -t upload`
3. **TUTUP Serial Monitor** (satu port hanya bisa dipakai satu program).
4. Buka GUI di **Chrome/Edge desktop**, klik **“Hubungkan ESP32”**, pilih port.

Firmware mengirim JSON 10×/detik, cocok dengan parser GUI (`espSerial.ts`):

```json
{"art":4,"ven":130,"rpm":72,"flow":281,"block":false}
```

- `art` = tekanan terukur (mmHg) dari sensor XGZP6847A.
- `ven`, `rpm`, `flow`, `block` = placeholder biar kompatibel. Isi sensor/logika
  aslimu kalau sudah ada sensor kedua.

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
