# Rangkaian Lengkap — Sistem Monitor Hemodialisis

ESP32-S3 DevKitC-1 (N16R8) + ADS1220 + 2 sensor XGZP6847A + L298N + buzzer +
relay + LED + sensor RPM + 3 tombol. Pin sesuai PCB **Hemodialisis_N16R8**.

> Firmware: [src/main.cpp](src/main.cpp) · GUI: `Medical Monitoring Dashboard`

---

## 1. Peta pin ESP32-S3 (master)

| GPIO | Ke | Fungsi | Sudah di PCB? |
|------|-----|--------|:---:|
| 10 | ADS1220 | CS | ✅ |
| 11 | ADS1220 | MOSI (DIN) | ✅ |
| 12 | ADS1220 | SCLK | ✅ |
| 13 | ADS1220 | MISO (DOUT) | ✅ |
| 14 | ADS1220 | DRDY | ✅ |
| 4 | L298N | IN1 (motor A) | ✅ |
| 5 | L298N | IN2 (motor A) | ✅ |
| 15 | L298N | ENA (PWM motor A) | ✅ |
| 6 | L298N | IN3 (motor B) | ✅ |
| 7 | L298N | IN4 (motor B) | ✅ |
| 16 | L298N | ENB (PWM motor B) | ✅ |
| 17 | Relay | RELAY_IN | ✅ |
| 18 | Buzzer | BUZZ | ✅ |
| 38 | LED1 | indikator RUN | ✅ |
| 39 | LED2 | cadangan | ✅ |
| 40 | LED3 | indikator ALARM | ✅ |
| 8 | AS5600 (RPM) | SDA (I2C) | via JST J12 |
| 9 | AS5600 (RPM) | SCL (I2C) | via JST J12 |
| 1 | Tombol | Start/Stop pompa | via header J13 |
| 2 | Tombol | Emergency stop | via header J13 |
| 21 | Tombol | Reset alarm | via header J13 |

---

## 2. Blok diagram keseluruhan

```
             ┌──────────── 12V DC adapter ────────────┐
             │                                         │
             ▼                                         ▼
      ┌─────────────┐  +12V motor            ┌──────────────────┐
      │   L298N     │◄──────────────         │  Buck MP1584     │
      │  driver     │                        │  12V → 5V        │
      │             │   OUT1/OUT2            └───────┬──────────┘
      │  ENA IN1 IN2│──────────► [ Motor Pompa 12V ] │ +5V
      └──▲───▲───▲──┘                                 │
         │15 │4  │5                                    ├──► Sensor VENA  Vdd
   ┌─────┴───┴───┴───────────────────────────────┐    ├──► Sensor ARTERI Vdd
   │              ESP32-S3 DevKitC-1              │    ├──► Relay module VCC
   │                                             │◄───┘ (5V pin / VIN)
   │  3V3 ──┬──► ADS1220 (VDD/AVDD/DVDD)          │
   │        ├──► Hall sensor RPM VCC              │       ADS1220
   │        └──► (pull-up internal tombol)        │    ┌──────────┐
   │  SPI 10/11/12/13/14 ◄──────────────────────────► │ CS MOSI  │
   │                                             │    │ SCLK MISO│
   │  AIN0 ◄── divider ◄── VENA OUT              │    │ DRDY     │
   │  AIN1 ◄── divider ◄── ARTERI OUT            │    │ AIN0 AIN1│
   │                                             │    └──────────┘
   │  18 ──► Buzzer    17 ──► Relay              │
   │  38/39/40 ──► LED1/2/3                      │
   │  8  ◄── RPM pulsa                           │
   │  1/2/9 ◄── Tombol Start/Emg/Reset ──► GND   │
   └─────────────────────────────────────────────┘
        ▲
        └── USB ke laptop (data + program) → GUI Web Serial 115200
```

---

## 3. Detail per blok

### a. Sensor tekanan → ADS1220
Dua kanal, masing-masing pakai pembagi tegangan (output sensor 0.5–4.5 V
diturunkan agar aman di bawah ref ADS1220 2.048 V).

```
VENA OUT   ──[ R1 15k ]──┬──► AIN0        ARTERI OUT ──[ R1 15k ]──┬──► AIN1
                       [ R2 10k ]                                [ R2 10k ]
                         └──► GND                                  └──► GND
```
- Sensor: Vdd → **+5V**, Vss → GND, OUT → divider. Pin 1,2,6 = N/C.
- ADS1220: VDD/AVDD/DVDD → **3V3**, GND/AVSS/DVSS → GND.
- `Vsensor = Vadc × 2.5`. Pakai resistor 1% metal film.
- VENA = XGZP6847A**200KPG** (0–200 kPa) · ARTERI = XGZP6847A**100KPGN** (−100–0 kPa).

### b. Motor pompa → L298N
```
ESP GPIO15 (ENA) → ENA        ESP GPIO4 (IN1) → IN1        ESP GPIO5 (IN2) → IN2
L298N +12V  → adapter 12V(+)           L298N GND → GND bersama
L298N OUT1/OUT2 → 2 kabel motor Kamoer KHM-SW3N40
Jumper "5V-EN" L298N: PASANG (pakai regulator 5V internalnya).
```
- Maju: IN1=HIGH, IN2=LOW, ENA=PWM (firmware `PUMP_PWM`, default 255 = penuh).
- Motor B (IN3=6, IN4=7, ENB=16) disiapkan untuk pompa ke-2/cadangan.
- Logic L298N aman dikendalikan 3.3V (ambang HIGH ~2.3 V).

### c. Buzzer & Relay
```
Buzzer (+) → GPIO18 , (–) → GND
Relay IN → GPIO17 , VCC → 5V , GND → GND
```
- Jika buzzer/relay aktif-LOW, ubah `BUZZER_ON`/`RELAY_ON` di [src/main.cpp](src/main.cpp).

### d. LED status
Tiap LED: `GPIO → resistor 220Ω → anoda LED → katoda → GND`.
```
GPIO38 → LED1 (RUN, hijau)   GPIO39 → LED2 (cadangan)   GPIO40 → LED3 (ALARM, merah)
```

### e. Sensor RPM = AS5600 (I2C) — via JST J12
```
AS5600 VCC → 3V3   GND → GND   SDA → GPIO8   SCL → GPIO9   DIR → GND
```
- **Magnet diametrik** ditempel di **poros motor/pompa**, AS5600 menghadapnya (jarak ~1–3mm).
- AS5600 jalan di **3V3**. DIR ke GND (arah tetap).
- Firmware baca `getAngularSpeed(AS5600_MODE_RPM)` → RPM. `flow = RPM × ML_PER_REV`
  (kalibrasi `ML_PER_REV` dengan menakar cairan per N putaran).
- Library: `robtillaart/AS5600` (sudah di platformio.ini).

### f. Tombol eksternal — via header J13
Satu kaki ke GPIO, satu kaki ke **GND** (aktif-LOW, pull-up internal, tanpa resistor).
```
GPIO1  ─┤ ├─ GND   (Start/Stop pompa)
GPIO2  ─┤ ├─ GND   (Emergency stop)
GPIO21 ─┤ ├─ GND   (Reset alarm)
```

---

## 4. Distribusi daya

| Rail | Sumber | Memberi daya ke |
|------|--------|-----------------|
| **12V** | Adapter DC | L298N (+12V motor) · input Buck MP1584 |
| **5V** | Buck MP1584 (12V→5V) | Sensor VENA & ARTERI (Vdd) · ESP (pin 5V/VIN) · Relay VCC |
| **3V3** | Regulator ESP32 | ADS1220 · Sensor RPM (hall) · pull-up tombol |

---

## 5. ⚠️ Aturan wajib
1. **Semua GND disatukan**: adapter 12V, buck 5V, L298N, ESP, ADS1220, sensor,
   relay, buzzer, hall. Tanpa common ground pembacaan kacau.
2. **3 level tegangan**: motor/L298N **12V**, sensor tekanan **5V**, ADS1220 & hall **3V3**. Jangan tertukar.
3. Saat motor jalan, **jangan andalkan daya USB** — motor 12W tarik arus besar.
   Beri ESP daya dari Buck 5V; USB hanya untuk data/program.
4. Sensor RPM & pulsa logic harus **3.3V**, jangan 5V langsung ke GPIO.

---

## 6. Protokol komunikasi (USB Serial 115200)

**GUI → ESP (perintah 1 karakter):**
`1`/`0` stream on/off · `K`/`k` pompa · `R`/`r` relay · `B`/`b` buzzer · `?` status.

**ESP → GUI:**
- Data: `{"art":<mmHg>,"ven":<mmHg>,"rpm":<rpm>,"flow":<mL/min>,"block":<bool>}`
- Event tombol fisik: `{"btn":"start"|"stop"|"emergency"|"reset"}`

Mode diatur di [src/main.cpp](src/main.cpp): `MODE_GUI 0` = tes (teks terbaca),
`MODE_GUI 1` = JSON untuk GUI.
