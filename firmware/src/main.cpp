/*
 * ============================================================================
 *  Tes 2 Sensor Tekanan XGZP6847A  -  ESP32-S3 WROOM-1 + ADS1220 (ADC 24-bit)
 * ============================================================================
 *
 *  Sensor VENA   : XGZP6847A200KPG   (0..200 kPa, OUT 0.5..4.5 V @ 5V)  -> AIN0
 *  Sensor ARTERI : XGZP6847A100KPGN  (-100..0 kPa, OUT 0.5..4.5 V @ 5V) -> AIN1
 *  ADC           : ADS1220 (sama seperti project battery-monitor-ads1220)
 *
 *  Catatan sensor arteri (100KPGN) -> garis TERBALIK (datasheet):
 *     OUT 0.5 V = -100 kPa  ...  OUT 4.5 V = 0 kPa
 *  jadi makin vakum, tegangan makin kecil. Dihitung linear otomatis di bawah.
 *
 *  ------------------------------------------------------------------------
 *  RANGKAIAN
 *  ------------------------------------------------------------------------
 *
 *   ADS1220            ESP32-S3            (SPI, sama dgn project baterai)
 *   -------            --------
 *   SCLK   ----------> GPIO 4
 *   MISO   ----------> GPIO 5   (DOUT)
 *   MOSI   ----------> GPIO 6   (DIN)
 *   DRDY   ----------> GPIO 8   (aktif LOW)
 *   CS     ----------> GPIO 7
 *   VDD/AVDD/DVDD ---> 3V3
 *   GND/AVSS/DVSS ---> GND
 *
 *   Tiap sensor XGZP6847A (DIP-6): pin3=Vss->GND, pin4=Vdd->+5V, pin5=OUT.
 *   pin1,2,6 = N/C (biarkan terbuka). Tiap OUT lewat pembagi tegangan sendiri:
 *
 *     VENA  OUT --[ R1=15k ]--+--> AIN0        ARTERI OUT --[ R1=15k ]--+--> AIN1
 *                             |                                         |
 *                          [ R2=10k ]                               [ R2=10k ]
 *                             |                                         |
 *     GND -------------------+--> AVSS         GND --------------------+--> AVSS
 *
 *     Vadc = Vsensor * 0.4 ;  Vsensor = Vadc * 2.5
 *     4.5V sensor -> 1.80V di AINx (aman, di bawah ref 2.048V)
 *
 *  POWER: kedua sensor 5V (pin 5V/VIN DevKitC-1). ADS1220 di 3V3.
 *         SEMUA GND disatukan (2 sensor, ADS1220, ESP32).
 * ============================================================================
 */

#include <Arduino.h>
#include <SPI.h>
#include <Wire.h>
#include "AS5600.h"   // RobTillaart AS5600 (sensor kecepatan magnetik I2C)
#include "net.h"      // jalur WiFi (hotspot/router + WebSocket + GUI tertanam)

// ===========================================================================
//  MODE OUTPUT
//    0 = TEST  -> angka terbaca manusia (cek sensor di Serial Monitor)
//    1 = GUI   -> JSON 1 baris/sampel untuk dashboard web (Web Serial)
// ===========================================================================
#define MODE_GUI   1

// ---------------------------------------------------------------------------
//  Pin ADS1220 (identik project baterai)
// ---------------------------------------------------------------------------
//  >> Pin SESUAI PCB Hemodialisis_N16R8 (hasil baca schematic KiCad) <<
//  ADS1220 (SPI)
#define PIN_CS     10          // CS
#define PIN_MOSI   11          // MOSI (DIN)
#define PIN_SCLK   12          // SCLK
#define PIN_MISO   13          // MISO (DOUT)
#define PIN_DRDY   14          // DRDY

//  L298N - Motor A = blood pump (ENA = PWM kecepatan, IN1/IN2 = arah)
#define PIN_ENA    15          // ENA (enable/PWM motor A)
#define PIN_IN1    4           // IN1
#define PIN_IN2    5           // IN2
//  L298N - Motor B = cadangan/pompa ke-2 (ENB, IN3, IN4)
#define PIN_ENB    16          // ENB
#define PIN_IN3    6           // IN3
#define PIN_IN4    7           // IN4

//  Aktuator lain
#define PIN_RELAY  17          // RELAY_IN
#define PIN_BUZZER 18          // BUZZ
#define BUZZER_ON  HIGH        // ganti ke LOW kalau buzzer-mu aktif-LOW
#define BUZZER_OFF LOW
#define RELAY_ON   HIGH        // modul relay aktif-HIGH (energize saat pin HIGH)
#define RELAY_OFF  LOW

//  LED status (opsional)
#define PIN_LED1   38          // indikator RUN (pompa jalan / Start)
#define PIN_LED2   39          // indikator STANDBY (idle / setelah Stop)
#define PIN_LED3   40          // indikator ALARM (EMERGENCY, berkedip + buzzer)

// ---------------------------------------------------------------------------
//  Sensor kecepatan motor (RPM) = AS5600 (magnetik, I2C). flow = RPM * ML_PER_REV
//    Magnet diametrik di poros motor/pompa. Modul AS5600 via JST (J12 di PCB).
//    DIR disambung GND (arah tetap). AS5600 jalan di 3V3.
// ---------------------------------------------------------------------------
#define PIN_SDA        8       // I2C SDA (= net SDA / GPIO8)
#define PIN_SCL        9       // I2C SCL (= net SCL / GPIO9)
#define ML_PER_REV     3.9f    // kalibrasi pompa peristaltik (mL per putaran)

// ---------------------------------------------------------------------------
//  Tombol eksternal (header J13 di PCB). Aktif-LOW (INPUT_PULLUP).
//  Tekan -> aksi lokal + kirim event ke GUI.
// ---------------------------------------------------------------------------
#define PIN_BTN_STARTSTOP 1    // start/stop pompa  (net BTN_START)
#define PIN_BTN_EMERGENCY 2    // emergency stop    (net BTN_EMG)
#define PIN_BTN_RESET     21   // reset alarm       (net BTN_RESET)

// ---------------------------------------------------------------------------
//  Pembagi tegangan di tiap output sensor (kedua kanal pakai nilai sama)
// ---------------------------------------------------------------------------
#define R1_TOP      15000.0f   // dari OUT sensor ke AINx
#define R2_BOTTOM   10000.0f   // dari AINx ke GND
#define DIV_RATIO   ((R1_TOP + R2_BOTTOM) / R2_BOTTOM)   // = 2.5

#define KPA_TO_MMHG 7.50062f

// ---------------------------------------------------------------------------
//  Konstanta ADS1220
// ---------------------------------------------------------------------------
#define ADS1220_VREF   2.048f
#define ADS1220_FS     8388608.0f  // 2^23

#define CMD_RESET   0x06
#define CMD_START   0x08
#define CMD_RDATA   0x10
#define CMD_RREG    0x20
#define CMD_WREG    0x40

// Filter: median (buang spike) lalu EWMA (haluskan antar waktu)
#define EWMA_ALPHA  0.2f
#define MEDIAN_N    7   // (dulu 15) lebih sedikit → loop lebih gesit, tombol/alarm responsif

SPISettings adsSPI(1000000, MSBFIRST, SPI_MODE1);

// ---------------------------------------------------------------------------
//  Definisi kanal sensor
//    reg0 : nilai Register0 (MUX + gain1 + PGA bypass)
//           AIN0-AVSS = 0x81 (1000 000 1) , AIN1-AVSS = 0x91 (1001 000 1)
//    vOutMin/Max : tegangan output sensor pada pMin/pMax (datasheet)
//    pMinKpa : tekanan saat OUT = vOutMin ; pMaxKpa : tekanan saat OUT = vOutMax
// ---------------------------------------------------------------------------
struct Kanal {
  const char* nama;
  uint8_t reg0;
  float   calGain, calOffset;   // koreksi opsional: Vsensor*calGain + calOffset
  float   vOutMin, vOutMax;
  float   pMinKpa, pMaxKpa;
  double  rawFilt;
  bool    ewmaReset;
  double  rawMedV;   // tegangan median PRA-EWMA (untuk sinyal "raw" ke GUI)
};

// VENA : 200KPG   -> 0.5V=0 kPa , 4.5V=200 kPa
Kanal vena   = { "VENA",   0x81, 1.0f, 0.0f, 0.5f, 4.5f,   0.0f, 200.0f, 0.0, true, 0.0 };
// ARTERI: 100KPGN -> 0.5V=-100 kPa , 4.5V=0 kPa (garis terbalik)
Kanal arteri = { "ARTERI", 0x91, 1.0f, 0.0f, 0.5f, 4.5f, -100.0f,  0.0f, 0.0, true, 0.0 };

// ---------------------------------------------------------------------------
//  Level rendah ADS1220
// ---------------------------------------------------------------------------
static inline void adsCmd(uint8_t cmd) {
  SPI.beginTransaction(adsSPI);
  digitalWrite(PIN_CS, LOW);
  SPI.transfer(cmd);
  digitalWrite(PIN_CS, HIGH);
  SPI.endTransaction();
}

void adsWriteReg(uint8_t reg, uint8_t value) {
  SPI.beginTransaction(adsSPI);
  digitalWrite(PIN_CS, LOW);
  SPI.transfer(CMD_WREG | (reg << 2) | 0x00);
  SPI.transfer(value);
  digitalWrite(PIN_CS, HIGH);
  SPI.endTransaction();
}

uint8_t adsReadReg(uint8_t reg) {
  SPI.beginTransaction(adsSPI);
  digitalWrite(PIN_CS, LOW);
  SPI.transfer(CMD_RREG | (reg << 2) | 0x00);
  uint8_t value = SPI.transfer(0xFF);
  digitalWrite(PIN_CS, HIGH);
  SPI.endTransaction();
  return value;
}

void adsInit() {
  adsCmd(CMD_RESET);
  delay(5);
  adsWriteReg(0x00, 0x81);  // MUX AIN0 (akan diganti per kanal sebelum baca)
  adsWriteReg(0x01, 0x80);  // DR=330SPS (dulu 20), normal, single-shot → konversi ~3ms
  adsWriteReg(0x02, 0x10);  // VREF internal 2.048V, filter tolak 50Hz
  adsWriteReg(0x03, 0x00);  // default
  delay(5);
}

// Baca satu konversi single-shot, kode 24-bit bertanda.
int32_t adsReadRaw() {
  adsCmd(CMD_START);
  uint32_t t0 = millis();
  while (digitalRead(PIN_DRDY) == HIGH) {
    if (millis() - t0 > 15) break;  // timeout aman (330SPS ~3ms; cukup 15ms)
  }
  SPI.beginTransaction(adsSPI);
  digitalWrite(PIN_CS, LOW);
  SPI.transfer(CMD_RDATA);
  uint8_t b0 = SPI.transfer(0xFF);
  uint8_t b1 = SPI.transfer(0xFF);
  uint8_t b2 = SPI.transfer(0xFF);
  digitalWrite(PIN_CS, HIGH);
  SPI.endTransaction();

  int32_t raw = ((int32_t)b0 << 16) | ((int32_t)b1 << 8) | b2;
  if (raw & 0x00800000) raw |= 0xFF000000;  // sign-extend 24->32 bit
  return raw;
}

// Pilih kanal (set MUX) lalu baca tegangan AINx terfilter (median+EWMA).
double bacaVadc(Kanal &k) {
  adsWriteReg(0x00, k.reg0);   // arahkan MUX ke kanal ini
  delayMicroseconds(50);

  int32_t s[MEDIAN_N];
  for (int i = 0; i < MEDIAN_N; i++) s[i] = adsReadRaw();
  for (int i = 1; i < MEDIAN_N; i++) {       // insertion sort
    int32_t key = s[i]; int j = i - 1;
    while (j >= 0 && s[j] > key) { s[j + 1] = s[j]; j--; }
    s[j + 1] = key;
  }
  double rawMed = (double)s[MEDIAN_N / 2];
  k.rawMedV = (rawMed / ADS1220_FS) * ADS1220_VREF;   // simpan median pra-EWMA (Volt)

  if (k.ewmaReset) { k.rawFilt = rawMed; k.ewmaReset = false; }
  else             { k.rawFilt = EWMA_ALPHA * rawMed + (1.0 - EWMA_ALPHA) * k.rawFilt; }

  return (k.rawFilt / ADS1220_FS) * ADS1220_VREF;   // Volt di AINx
}

// Hasil olahan satu kanal
struct Hasil { double vAdc, vSensor, pKpa, pMmhg, pMmhgRaw; };

// Konversi tegangan AINx -> tekanan (mmHg), dipakai untuk nilai terfilter & raw
static double voltKeMmhg(Kanal &k, double vAdc) {
  double vSensor = vAdc * DIV_RATIO * k.calGain + k.calOffset;
  double frac = (vSensor - k.vOutMin) / (k.vOutMax - k.vOutMin);
  if (frac < 0) frac = 0;
  if (frac > 1) frac = 1;
  double pKpa = k.pMinKpa + frac * (k.pMaxKpa - k.pMinKpa);
  return pKpa * KPA_TO_MMHG;
}

Hasil ukur(Kanal &k) {
  Hasil h;
  h.vAdc    = bacaVadc(k);                 // isi juga k.rawMedV (pra-EWMA)
  h.vSensor = h.vAdc * DIV_RATIO * k.calGain + k.calOffset;

  double frac = (h.vSensor - k.vOutMin) / (k.vOutMax - k.vOutMin);
  if (frac < 0) frac = 0;
  if (frac > 1) frac = 1;
  h.pKpa     = k.pMinKpa + frac * (k.pMaxKpa - k.pMinKpa);
  h.pMmhg    = h.pKpa * KPA_TO_MMHG;        // terfilter (median + EWMA)
  h.pMmhgRaw = voltKeMmhg(k, k.rawMedV);    // raw (median pra-EWMA) -> tampilkan pulsasi
  return h;
}

// Peringatan status untuk mode tes
const char* statusKanal(Kanal &k, const Hasil &h) {
  if (h.vSensor < k.vOutMin - 0.15f) return "? OUT<0.5V (cek wiring/5V)";
  if (h.vSensor > k.vOutMax + 0.15f) return "? OUT>4.5V (cek divider)";
  if (h.vAdc    > 1.95f)             return "! dekat ref 2.048V";
  return "OK";
}

// ---------------------------------------------------------------------------
//  Status aktuator + streaming (dikendalikan GUI via perintah serial)
// ---------------------------------------------------------------------------
bool streaming = true;   // true = kirim data; GUI bisa stop/mulai
bool buzzerOn  = false;
bool relayOn   = false;
bool pumpOn    = false;

#define PUMP_PWM   255   // 0..255 kecepatan motor A (255 = penuh). Default saat boot.
uint8_t pumpPwm = PUMP_PWM;   // kecepatan aktif (bisa diatur GUI via 'V<nilai>')

// Kick-start: motor butuh PWM ~180 untuk mulai berputar dari diam (uji 26 Des 2026),
// padahal setelah berputar bisa jalan di PWM lebih rendah. Saat pompa mulai, ENA diberi
// PWM penuh sebentar lalu turun ke nilai target (manual/PID). Non-blocking.
#define KICK_PWM 255
#define KICK_MS  400
uint32_t tKick = 0;            // 0 = tidak sedang kick
void mulaiKick() { analogWrite(PIN_ENA, KICK_PWM); tKick = millis() | 1; }
void cekKick() {
  if (tKick && millis() - tKick >= KICK_MS) {
    tKick = 0;
    if (pumpOn) analogWrite(PIN_ENA, pumpPwm);
  }
}

// ---------------------------------------------------------------------------
//  Kendali PID kecepatan pompa (umpan balik: tekanan ARTERI terfilter, 10 Hz)
//  Perintah 'C<sp>,<Kp>,<Ki>,<Kd>,<PWMmin>,<PWMmax>;'  → PID aktif
//           'c'                                       → kembali manual
//  Bawaan = manual. 'V' (PWM manual) juga mematikan PID.
//  e = Parteri − setpoint  (e > 0: hisapan kurang negatif → PWM naik)
// ---------------------------------------------------------------------------
bool  pidOn  = false;
float pidSp  = -80.0f;           // mmHg (negatif)
float pidKp  = 1.5f, pidKi = 3.0f, pidKd = 0.0f;   // uji alat 31 Des 2026 (4 ulangan, Kd 0 terbaik)
int   pidMin = 160,  pidMax = 255;
float pidI   = 0.0f;             // suku integral (satuan PWM)
float pidPrev = NAN;             // tekanan sebelumnya (suku D pada pengukuran)

void pidReset(float awal) { pidI = constrain(awal, (float)pidMin, (float)pidMax); pidPrev = NAN; }

// PWM awal PID saat pompa mulai: diperkirakan dari setpoint lewat peta statis PWM–tekanan
// (uji 26 Des 2026), minimal PID_START_MIN agar motor kuat mulai berputar. Dengan ini
// mode PID tidak memakai kick-start 255 yang membuat tekanan turun melewati setpoint.
#define PID_START_MIN 190
const float petaPwm[]  = {160, 180, 200, 220, 240, 255};
const float petaMmhg[] = {-29.5f, -47.9f, -57.6f, -69.1f, -94.2f, -122.3f};
int pwmAwalPid(float sp) {
  float u = petaPwm[5];
  if (sp >= petaMmhg[0]) u = petaPwm[0];
  else for (int i = 0; i < 5; i++)
    if (sp >= petaMmhg[i + 1]) {
      u = petaPwm[i] + (petaPwm[i + 1] - petaPwm[i]) * (sp - petaMmhg[i]) / (petaMmhg[i + 1] - petaMmhg[i]);
      break;
    }
  return constrain((int)lroundf(u), max(pidMin, PID_START_MIN), pidMax);
}

void pidStep(float p, float dt) {
  float e = p - pidSp;
  float d = isnan(pidPrev) ? 0.0f : (p - pidPrev) / dt;
  pidPrev = p;
  float u0 = pidKp * e + pidI + pidKd * d;
  // anti-windup: integral berhenti bila keluaran sudah jenuh ke arah yang sama
  bool jenuhAtas = (u0 >= pidMax && e > 0), jenuhBawah = (u0 <= pidMin && e < 0);
  if (!jenuhAtas && !jenuhBawah) pidI += pidKi * e * dt;
  pidI = constrain(pidI, (float)pidMin, (float)pidMax);
  float u = constrain(pidKp * e + pidI + pidKd * d, (float)pidMin, (float)pidMax);
  pumpPwm = (uint8_t)lroundf(u);
  if (!tKick) analogWrite(PIN_ENA, pumpPwm);
}

// Batas alarm vena (mmHg) untuk deteksi sumbatan. Mengikuti setelan GUI ('T').
#define VEN_ALARM_DEFAULT 250
int venAlarm = VEN_ALARM_DEFAULT;

// Pengaman komunikasi: selama pompa jalan dari GUI, GUI mengirim 'H' tiap 1 dtk.
// Bila 'H' hilang > HB_TIMEOUT (USB lepas / GUI tertutup) → pompa stop + alarm.
// Baru aktif setelah 'H' pertama, jadi tombol fisik tanpa laptop tetap normal.
#define HB_TIMEOUT 3000   // ms
bool     hbAktif = false;
uint32_t tHb     = 0;

// buzzerOn = alarm EMERGENCY aktif. Saat aktif, buzzer+LED3 TIDAK solid,
// tapi mengikuti pola beep/kedip di updateAlarm() (non-blocking).
void kirim(const char *line);   // di bawah: kirim ke USB + WiFi

void setBuzzer(bool on) {
  buzzerOn = on;
  if (!on) {                                   // alarm dimatikan → langsung diam
    digitalWrite(PIN_BUZZER, BUZZER_OFF);
    digitalWrite(PIN_LED3, LOW);               // LED3 = alarm
  }
}
void setRelay (bool on) { relayOn  = on; digitalWrite(PIN_RELAY,  on ? RELAY_ON  : RELAY_OFF ); }

// Pola alarm EMERGENCY: tiap siklus 5 s → 3 beep rapat; buzzer & LED3 berkedip
// bersamaan mengikuti beep, lalu hening sampai siklus 5 s berikutnya.
#define ALARM_CYCLE     2000   // periode satu siklus (ms) — beep-beep-beep tiap 2 dtk
#define ALARM_BEEP_ON    120   // durasi tiap beep (ms)
#define ALARM_BEEP_OFF   120   // jeda antar beep (ms)
#define ALARM_BEEPS        3   // jumlah beep per siklus

// Beep konfirmasi singkat saat pompa mulai (Start) dan saat pompa berhenti normal
// (Stop). Selama pompa berjalan buzzer diam; saat alarm, pola beep-beep-beep di atas
// mengambil alih. Non-blocking: cukup set tenggat.
#define BEEP_START_MS    150   // lama bunyi konfirmasi Start/Stop (ms)
uint32_t beepEnd = 0;
void startBeep() { beepEnd = millis() + BEEP_START_MS; }

void updateAlarm() {
  if (buzzerOn) {                              // EMERGENCY: pola beep + kedip
    const uint32_t span  = ALARM_BEEP_ON + ALARM_BEEP_OFF;
    const uint32_t burst = span * ALARM_BEEPS; // lama "beep beep beep"
    uint32_t phase = millis() % ALARM_CYCLE;
    bool on = (phase < burst) && ((phase % span) < ALARM_BEEP_ON);
    digitalWrite(PIN_BUZZER, on ? BUZZER_ON : BUZZER_OFF);
    digitalWrite(PIN_LED3,   on ? HIGH      : LOW);   // LED3 berkedip bareng beep
    return;
  }
  // Bukan alarm → tangani beep konfirmasi Start (buzzer saja, LED3 tetap diurus
  // updateIndicators). Di luar jendela beep, buzzer dipastikan mati.
  digitalWrite(PIN_BUZZER, (millis() < beepEnd) ? BUZZER_ON : BUZZER_OFF);
}

// Motor A (blood pump) via L298N: IN1=HIGH,IN2=LOW = maju; ENA = kecepatan.
// Relay = master power 12V pompa → harus ON dulu sebelum motor dapat daya.
void setPump(bool on) {
  if (on != pumpOn) startBeep();     // "biip" sekali saat Start dan saat Stop
  pumpOn = on;
  if (on) {
    setRelay(true);                  // beri daya 12V dulu
    if (pidOn) { pumpPwm = pwmAwalPid(pidSp); pidReset(pumpPwm); }   // PID mulai dari PWM perkiraan setpoint
    digitalWrite(PIN_IN1, HIGH);
    digitalWrite(PIN_IN2, LOW);
    if (!pidOn && pumpPwm > 0 && pumpPwm < KICK_PWM) mulaiKick();   // dorongan awal (manual saja)
    else { tKick = 0; analogWrite(PIN_ENA, pumpPwm); }
  } else {
    tKick = 0;
    hbAktif = false;                 // pompa mati → pengaman tak perlu aktif
    digitalWrite(PIN_IN1, LOW);      // matikan motor dulu
    digitalWrite(PIN_IN2, LOW);
    analogWrite(PIN_ENA, 0);
    setRelay(false);                 // baru putus daya 12V
  }
  // LED (RUN/STANDBY) diurus updateIndicators() agar status selalu konsisten.
}

// Pompa jalan dari GUI tapi GUI tak terdengar lagi → hentikan & bunyikan alarm.
void cekHeartbeat() {
  if (!pumpOn || !hbAktif) return;
  if (millis() - tHb > HB_TIMEOUT) {
    setPump(false);
    setBuzzer(true);                 // berhenti lewat tombol RESET atau GUI
    kirim("{\"btn\":\"watchdog\"}");
  }
}

// Indikator 3-status (prioritas EMERGENCY > RUN > STANDBY):
//   LED1 = RUN     (pompa jalan / Start)
//   LED2 = STANDBY (idle / setelah Stop)
//   LED3 = ALARM   (EMERGENCY; berkedip + buzzer, diurus updateAlarm())
void updateIndicators() {
  if (buzzerOn) {              // EMERGENCY
    digitalWrite(PIN_LED1, LOW);
    digitalWrite(PIN_LED2, LOW);
    // LED3 dibiarkan untuk updateAlarm() (berkedip bareng beep)
  } else if (pumpOn) {         // RUN
    digitalWrite(PIN_LED1, HIGH);
    digitalWrite(PIN_LED2, LOW);
    digitalWrite(PIN_LED3, LOW);
  } else {                     // STANDBY / STOP
    digitalWrite(PIN_LED1, LOW);
    digitalWrite(PIN_LED2, HIGH);
    digitalWrite(PIN_LED3, LOW);
  }
}

// ---------------------------------------------------------------------------
//  RPM: dibaca dari AS5600 (sudut absolut magnetik, via I2C).
//  getAngularSpeed(AS5600_MODE_RPM) -> kecepatan putaran langsung dalam RPM.
// ---------------------------------------------------------------------------
AS5600 as5600;   // pakai Wire default (SDA/SCL di-set di setup)

// Kembalikan RPM saat ini (absolut, arah diabaikan). 0 bila diam.
float bacaRpm() {
  float rpm = as5600.getAngularSpeed(AS5600_MODE_RPM);
  if (isnan(rpm) || isinf(rpm)) return 0.0f;   // AS5600 tak terbaca -> 0 (biar JSON tetap valid)
  return fabsf(rpm);
}

/* Perintah dari GUI — SAMA untuk USB (Serial) dan WiFi (WebSocket):
     '1' mulai streaming   '0' stop streaming
     'B' buzzer ON         'b' buzzer OFF
     'K' pompa (motor) ON  'k' pompa OFF
     'R' relay ON          'r' relay OFF
     'V' set kecepatan pompa: 'V'+angka 0..255 (mis. "V180")
     'H' sinyal hidup dari GUI (tiap 1 dtk selama pompa jalan)
     'T' batas alarm vena: 'T'+mmHg+';' (mis. "T250;")
     'X' mode rekam mentah ON/OFF: tiap ~12 ms kirim "D,<ms>,<Vvena>,<Varteri>"
         (tegangan OUT sensor, 1 konversi per kanal, tanpa median/EWMA/clamp).
         Selama mode ini JSON GUI berhenti; pengaman heartbeat & tombol tetap jalan.
     'W' atur WiFi: "W<ssid>\t<password>\n"; "W\n" = lupakan (pakai hotspot ESP)
     'A' password hotspot ESP: "A<password min 8>\n"
     'N' status jaringan → {"net":{...}}
     'C' PID aktif: "C<sp>,<Kp>,<Ki>,<Kd>,<PWMmin>,<PWMmax>;"   'c' kembali manual
     '?' cetak status      (balasan diawali "ACK,")                           */
bool rekamRaw = false;   // mode rekam mentah (perintah 'X')

// Kirim satu baris ke USB dan ke semua klien WiFi.
void kirim(const char *line) {
  Serial.println(line);
  netBroadcast(line);
}

void kirimNet() { char b[256]; netInfoJson(b, sizeof b); kirim(b); }

// Parser per sumber (USB & WiFi punya status sendiri agar tidak tercampur).
struct Parser { char st = 0; char buf[100]; uint8_t n = 0; uint32_t t = 0; };
Parser pUsb, pWifi;

void terapkanV(Parser &p) {
  if (p.n > 0) {
    p.buf[p.n] = '\0';
    int v = constrain(atoi(p.buf), 0, 255);
    bool dariDiam = (pumpPwm == 0 && v > 0);
    pumpPwm = (uint8_t)v;
    pidOn = false;                               // PWM manual → PID mati
    if (pumpOn) {                                // terapkan langsung bila pompa jalan
      if (dariDiam && v < KICK_PWM) mulaiKick();  // motor diam → dorongan awal
      else if (!tKick) analogWrite(PIN_ENA, pumpPwm);
    }
  }
  p.st = 0; p.n = 0;
}

// 'C<sp>,<Kp>,<Ki>,<Kd>,<PWMmin>,<PWMmax>;' → aktifkan PID. Nilai tak valid → diabaikan.
void terapkanC(Parser &p) {
  p.buf[p.n] = '\0';
  float v[6]; int k = 0; char *q = p.buf;
  while (k < 6 && *q) { char *e; v[k] = strtof(q, &e); if (e == q) break; k++; q = (*e == ',') ? e + 1 : e; }
  p.st = 0; p.n = 0;
  if (k != 6 || v[0] > 0 || v[0] < -700 || v[1] < 0 || v[2] < 0 || v[3] < 0 ||
      v[4] < 0 || v[5] > 255 || v[4] >= v[5]) { kirim("ACK,pid=ditolak"); return; }
  bool baru = !pidOn;
  pidSp = v[0]; pidKp = v[1]; pidKi = v[2]; pidKd = v[3];
  pidMin = (int)v[4]; pidMax = (int)v[5];
  pidOn = true;
  if (baru) pidReset(pumpOn ? pumpPwm : pidMin);   // bumpless: mulai dari PWM sekarang
  pumpPwm = constrain(pumpPwm, pidMin, pidMax);
  if (pumpOn && !tKick) analogWrite(PIN_ENA, pumpPwm);
}

void terapkanTeks(Parser &p) {   // perintah W / A (diakhiri newline)
  p.buf[p.n] = '\0';
  if (p.st == 'W') {
    char *tab = strchr(p.buf, '\t');
    const char *pw = "";
    if (tab) { *tab = '\0'; pw = tab + 1; }
    netSetWifi(p.buf, pw);
  } else if (p.st == 'A') {
    if (!netSetApPass(p.buf)) kirim("ACK,ap=ditolak(min 8 karakter)");
  }
  p.st = 0; p.n = 0;
}

void perintahTunggal(char c) {
  switch (c) {
    case '1': streaming = true;  vena.ewmaReset = arteri.ewmaReset = true; break;
    case '0': streaming = false; break;
    case 'B': setBuzzer(true);  break;
    case 'b': setBuzzer(false); break;
    case 'K': setPump(true);    break;   // Start (beep singkat diatur setPump)
    case 'k': setPump(false);   break;
    case 'R': setRelay(true);   break;
    case 'r': setRelay(false);  break;
    case 'H': hbAktif = true; tHb = millis(); break;
    case 'X': rekamRaw = !rekamRaw; streaming = false; break;
    case 'N': kirimNet(); break;
    case 'c': pidOn = false; break;              // kembali ke PWM manual
    case '?': {
      char b[240];
      snprintf(b, sizeof b, "ACK,stream=%d,pump=%d,buzzer=%d,relay=%d,pwm=%d,limVen=%d,hb=%d,"
               "pid=%d,sp=%.0f,kp=%.3f,ki=%.3f,kd=%.3f,min=%d,max=%d",
               streaming, pumpOn, buzzerOn, relayOn, pumpPwm, venAlarm, hbAktif,
               pidOn, pidSp, pidKp, pidKi, pidKd, pidMin, pidMax);
      kirim(b);
      break;
    }
    case 'P': {   // tes keberadaan modul: pull-down internal, cek pull-up eksternal
      Wire.end();
      pinMode(PIN_SDA, INPUT_PULLDOWN);
      pinMode(PIN_SCL, INPUT_PULLDOWN);
      delay(5);
      int sda = 0, scl = 0;
      for (int i = 0; i < 20; i++) { sda += digitalRead(PIN_SDA); scl += digitalRead(PIN_SCL); delay(1); }
      Serial.printf("PULLTEST (pulldown internal ON) | SDA=%d/20 SCL=%d/20 | "
                    "HIGH(~20)=ada pull-up eksternal=modul tersambung+bertenaga; LOW(~0)=modul tidak tersambung/tanpa daya\n",
                    sda, scl);
      Wire.begin(PIN_SDA, PIN_SCL);
      break;
    }
    case 'I': {   // scan seluruh bus I2C + cek level pin
      Serial.printf("SCAN | SDA(GPIO%d)=%d SCL(GPIO%d)=%d (1=high/pull-up OK, 0=low/short/no-pullup)\n",
                    PIN_SDA, digitalRead(PIN_SDA), PIN_SCL, digitalRead(PIN_SCL));
      int found = 0;
      for (uint8_t a = 1; a < 127; a++) {
        Wire.beginTransmission(a);
        if (Wire.endTransmission() == 0) { Serial.printf("  device @0x%02X\n", a); found++; }
      }
      Serial.printf("SCAN done | %d device ditemukan (AS5600=0x36, AS5600L=0x40)\n", found);
      break;
    }
    case 'D': {   // diagnosa AS5600 (I2C + magnet)
      Wire.beginTransmission(0x36);
      bool ack = (Wire.endTransmission() == 0);
      float rpmNow = bacaRpm();
      Serial.printf(
        "AS5600 DIAG | i2c@0x36=%d conn=%d | magnet=%d weak=%d strong=%d | "
        "status=0x%02X agc=%d magnitude=%u angle=%u | rpm=%.1f\n",
        ack ? 1 : 0, as5600.isConnected() ? 1 : 0,
        as5600.detectMagnet() ? 1 : 0, as5600.magnetTooWeak() ? 1 : 0,
        as5600.magnetTooStrong() ? 1 : 0, as5600.readStatus(), as5600.readAGC(),
        as5600.readMagnitude(), as5600.rawAngle(), rpmNow);
      break;
    }
    default: break;   // abaikan newline / karakter lain
  }
}

void prosesByte(Parser &p, char c) {
  p.t = millis();
  switch (p.st) {
    case 'V':
      if (c >= '0' && c <= '9' && p.n < 3) { p.buf[p.n++] = c; if (p.n == 3) terapkanV(p); return; }
      terapkanV(p);                         // angka selesai → c diproses sebagai perintah baru
      break;
    case 'T':
      if (c >= '0' && c <= '9' && p.n < 4) { p.buf[p.n++] = c; return; }
      if (c == ';') {
        p.buf[p.n] = '\0';
        int v = atoi(p.buf);
        if (p.n > 0 && v >= 1 && v <= 1500) venAlarm = v;   // selain itu diabaikan
        p.st = 0; p.n = 0;
        return;
      }
      p.st = 0; p.n = 0;                    // format salah → abaikan, proses c
      break;
    case 'C':
      if (c == ';') { terapkanC(p); return; }
      if (p.n < sizeof(p.buf) - 1) p.buf[p.n++] = c;
      return;
    case 'W': case 'A':
      if (c == '\n' || c == '\r') { terapkanTeks(p); return; }
      if (p.n < sizeof(p.buf) - 1) p.buf[p.n++] = c;
      return;
  }
  if (c == 'V' || c == 'T' || c == 'W' || c == 'A' || c == 'C') { p.st = c; p.n = 0; return; }
  perintahTunggal(c);
}

// Akhir pesan / jeda: angka V yang menggantung diterapkan, sisanya dibuang.
void tutupParser(Parser &p) {
  if (p.st == 'V') terapkanV(p);
  else { p.st = 0; p.n = 0; }
}

void handleSerial() {
  while (Serial.available()) prosesByte(pUsb, (char)Serial.read());
  if (pUsb.st && millis() - pUsb.t > (pUsb.st == 'W' || pUsb.st == 'A' || pUsb.st == 'C' ? 500u : 30u))
    tutupParser(pUsb);

  char c;
  while (netReadByte(c)) {
    if (c == 0x04) tutupParser(pWifi);      // satu pesan WebSocket selesai
    else prosesByte(pWifi, c);
  }
}

// ---------------------------------------------------------------------------
//  Tombol fisik (debounce, aktif-LOW). pressed() true sekali saat ditekan.
// ---------------------------------------------------------------------------
struct Btn { uint8_t pin; bool stable; bool last; uint32_t tEdge; };
Btn bStart = { PIN_BTN_STARTSTOP, HIGH, HIGH, 0 };
Btn bEmg   = { PIN_BTN_EMERGENCY, HIGH, HIGH, 0 };
Btn bReset = { PIN_BTN_RESET,     HIGH, HIGH, 0 };

bool pressed(Btn &b) {
  bool r = digitalRead(b.pin);
  if (r != b.last) { b.last = r; b.tEdge = millis(); }
  if (millis() - b.tEdge > 40 && r != b.stable) {   // debounce 40 ms
    b.stable = r;
    if (b.stable == LOW) return true;               // edge tekan
  }
  return false;
}

// Baca ketiga tombol -> aksi hardware langsung + kirim event JSON ke GUI.
void handleButtons() {
  if (pressed(bStart)) {
    if (!pumpOn) { setPump(true);  kirim("{\"btn\":\"start\"}"); }
    else         { setPump(false); kirim("{\"btn\":\"stop\"}");  }
  }
  if (pressed(bEmg)) {                 // emergency: aman walau GUI putus
    setPump(false);
    setBuzzer(true);
    kirim("{\"btn\":\"emergency\"}");
  }
  if (pressed(bReset)) {
    setBuzzer(false);
    kirim("{\"btn\":\"reset\"}");
  }
}

// ---------------------------------------------------------------------------
//  Setup
// ---------------------------------------------------------------------------
void setup() {
  Serial.begin(115200);
  delay(500);

  pinMode(PIN_CS, OUTPUT);
  digitalWrite(PIN_CS, HIGH);
  pinMode(PIN_DRDY, INPUT_PULLUP);

  // L298N
  pinMode(PIN_IN1, OUTPUT); pinMode(PIN_IN2, OUTPUT); pinMode(PIN_ENA, OUTPUT);
  pinMode(PIN_IN3, OUTPUT); pinMode(PIN_IN4, OUTPUT); pinMode(PIN_ENB, OUTPUT);
  digitalWrite(PIN_IN3, LOW); digitalWrite(PIN_IN4, LOW); analogWrite(PIN_ENB, 0);

  // Aktuator & LED
  pinMode(PIN_LED1, OUTPUT); pinMode(PIN_LED2, OUTPUT); pinMode(PIN_LED3, OUTPUT);
  pinMode(PIN_BUZZER, OUTPUT); setBuzzer(false);
  digitalWrite(PIN_RELAY, RELAY_OFF);          // set non-aktif dulu (hindari klik saat boot)
  pinMode(PIN_RELAY,  OUTPUT); setRelay(false);
  setPump(false);

  // AS5600 (RPM) via I2C
  Wire.begin(PIN_SDA, PIN_SCL);
  as5600.begin();                 // DIR pin di-hardware ke GND (arah tetap)
  as5600.setDirection(AS5600_CLOCK_WISE);

  pinMode(PIN_BTN_STARTSTOP, INPUT_PULLUP);
  pinMode(PIN_BTN_EMERGENCY, INPUT_PULLUP);
  pinMode(PIN_BTN_RESET,     INPUT_PULLUP);

  SPI.begin(PIN_SCLK, PIN_MISO, PIN_MOSI, PIN_CS);
  adsInit();

  netSetup();        // WiFi: router tersimpan → atau hotspot "Hemodialisis-PA"

#if !MODE_GUI
  Serial.println();
  Serial.println("== TES 2 SENSOR XGZP6847A via ADS1220 + ESP32-S3 ==");
  uint8_t r0 = adsReadReg(0x00);
  Serial.printf("Register0 = 0x%02X (harus 0x81)\n", r0);
  if (r0 != 0x81)
    Serial.println("!! ADS1220 TIDAK terbaca. Cek SPI/CS/power 3V3.");
  Serial.printf("Rasio divider = %.3f (Vsensor = Vadc * %.3f)\n", DIV_RATIO, DIV_RATIO);
  Serial.println("VENA : AIN0  0..200 kPa  | ARTERI: AIN1  -100..0 kPa\n");
  Serial.println("kanal     Vadc(V)    Vsensor(V)     P(kPa)      P(mmHg)    status");
  Serial.println("-------------------------------------------------------------------");
#endif
}

// ---------------------------------------------------------------------------
//  Loop
// ---------------------------------------------------------------------------
void loop() {
  handleSerial();    // perintah dari GUI via USB & WiFi (buzzer/relay/pompa/stream)
  netLoop();         // status WiFi (router → hotspot bila gagal)
  if (netInfoChanged()) kirimNet();   // umumkan mode/IP WiFi ke GUI
  handleButtons();   // tombol fisik -> aksi lokal + event ke GUI
  cekHeartbeat();    // GUI/USB putus saat pompa jalan -> stop + alarm
  cekKick();         // akhiri dorongan awal motor setelah KICK_MS
  updateIndicators();// LED1=RUN / LED2=STANDBY / LED3=ALARM sesuai status
  updateAlarm();     // pola beep+kedip EMERGENCY (non-blocking, tiap loop)

  if (rekamRaw) {   // mode rekam: 1 konversi per kanal, tanpa median/EWMA/clamp
    adsWriteReg(0x00, vena.reg0);   delayMicroseconds(50);
    double vv = adsReadRaw() / ADS1220_FS * ADS1220_VREF * DIV_RATIO;
    adsWriteReg(0x00, arteri.reg0); delayMicroseconds(50);
    double va = adsReadRaw() / ADS1220_FS * ADS1220_VREF * DIV_RATIO;
    char b[48];
    snprintf(b, sizeof b, "D,%lu,%.5f,%.5f", (unsigned long)millis(), vv, va);
    kirim(b);
    delay(5);
    return;
  }

  static uint32_t tSampel = 0;
#if MODE_GUI
  const uint32_t PERIODE = 100;   // 10 Hz untuk GUI
#else
  const uint32_t PERIODE = 500;   // 2 Hz, enak dibaca saat tes
#endif

  if (!streaming) { delay(2); return; }               // GUI menghentikan stream
  if (millis() - tSampel < PERIODE) { delay(2); return; }
  tSampel = millis();

  static uint32_t tPid = 0;
  float dtPid = tPid ? (millis() - tPid) / 1000.0f : PERIODE / 1000.0f;
  tPid = millis();

  // Arteri dibaca dulu (hulu, sebelum pompa), lalu vena (hilir, setelah dialyzer)
  Hasil hArteri = ukur(arteri);
  Hasil hVena   = ukur(vena);

  if (pidOn && pumpOn && !tKick) pidStep((float)hArteri.pMmhg, dtPid);   // kendali PID 10 Hz

  float rpm  = bacaRpm();
  float flow = rpm * ML_PER_REV;

#if MODE_GUI
  // JSON untuk dashboard web. art = arteri (mmHg), ven = vena (mmHg).
  bool block = (lround(hVena.pMmhg) > venAlarm);   // sumbatan: vena lewat batas alarm GUI
  // limVen dikirim agar GUI bisa memastikan batasnya sama
  char b[200];
  snprintf(b, sizeof b,
           "{\"art\":%.2f,\"ven\":%.2f,\"artRaw\":%.2f,\"venRaw\":%.2f,"
           "\"rpm\":%.0f,\"flow\":%.0f,\"limVen\":%d,\"block\":%s,\"pwm\":%d,\"pid\":%d,\"sp\":%.0f}",
           (double)hArteri.pMmhg, (double)hVena.pMmhg, (double)hArteri.pMmhgRaw,
           (double)hVena.pMmhgRaw, (double)rpm, (double)flow, venAlarm,
           block ? "true" : "false", pumpOn ? pumpPwm : 0, pidOn ? 1 : 0, (double)pidSp);
  kirim(b);   // USB + WiFi
#else
  // Mode TES: cetak kedua kanal
  Serial.printf("%-7s %9.6f  %10.6f  %10.4f  %11.4f   %s\n",
                vena.nama, hVena.vAdc, hVena.vSensor, hVena.pKpa, hVena.pMmhg,
                statusKanal(vena, hVena));
  Serial.printf("%-7s %9.6f  %10.6f  %10.4f  %11.4f   %s\n",
                arteri.nama, hArteri.vAdc, hArteri.vSensor, hArteri.pKpa, hArteri.pMmhg,
                statusKanal(arteri, hArteri));
  Serial.printf("MOTOR   RPM = %6.1f   flow = %6.1f mL/min\n", rpm, flow);
  Serial.println();
#endif
}