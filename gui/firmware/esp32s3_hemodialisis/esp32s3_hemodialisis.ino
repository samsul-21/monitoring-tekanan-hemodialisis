/* ============================================================================
   Firmware ESP32-S3  —  Monitor Hemodinamik Hemodialisis
   ----------------------------------------------------------------------------
   Mengirim data ke web (GUI) lewat USB Serial sebagai JSON, satu baris per
   sampel, 10x per detik:

       {"art":-98,"ven":132,"rpm":72,"flow":281,"block":false}

   Web membacanya dengan Web Serial API (tombol "Hubungkan ESP32").

   ----------------------------------------------------------------------------
   CARA PAKAI SINGKAT
   ----------------------------------------------------------------------------
   1. Arduino IDE → Tools → Board → "ESP32S3 Dev Module".
   2. Pilih Port COM ESP32-S3 kamu, lalu Upload sketch ini.
   3. Default USE_SENSOR = 0 (MODE DUMMY): langsung mengirim data palsu yang
      realistis, jadi kamu bisa tes dulu apakah web berubah jadi "MCU Terhubung".
   4. Setelah sensor XGZP6847A terpasang, ubah USE_SENSOR jadi 1 lalu upload lagi.

   PENTING — baud rate harus 115200 (sudah cocok dengan web).
   Setelah upload, TUTUP Serial Monitor Arduino: satu port hanya bisa dibuka
   satu program. Kalau Serial Monitor terbuka, web tidak bisa connect.
   ============================================================================ */

// ======= KONFIGURASI =======================================================

#define USE_SENSOR      0     // 0 = data dummy (tes koneksi) | 1 = baca sensor asli
#define HAS_VEN_SENSOR  0     // 1 jika ada sensor tekanan ke-2 untuk VENA

// Pin ADC ESP32-S3 (pakai ADC1: GPIO1..GPIO10). Ganti sesuai wiring kamu.
const int PIN_ART = 4;        // sensor arteri  (XGZP6847A) -> GPIO4
const int PIN_VEN = 5;        // sensor vena    (opsional)  -> GPIO5

/* ---------------------------------------------------------------------------
   SENSOR XGZP6847A (output ANALOG, ratiometrik 0.5V..4.5V @ Vsupply 5V)

   ⚠️  Output sensor bisa sampai 4.5V, sedangkan ADC ESP32-S3 maksimum 3.3V.
       WAJIB pakai PEMBAGI TEGANGAN agar ESP tidak rusak, mis:
           Vout sensor ──[ R1=10k ]──┬──> GPIO (ADC)
                                     │
                                  [ R2=20k ]
                                     │
                                    GND
       Rasio di atas: Vadc = Vsensor * R2/(R1+R2) = Vsensor * 2/3.
       4.5V -> 3.0V (aman). Sesuaikan R1/R2 di bawah dengan resistor nyatamu.
--------------------------------------------------------------------------- */
const float DIV_R1 = 10000.0; // resistor atas (ke output sensor)
const float DIV_R2 = 20000.0; // resistor bawah (ke GND)

// Rentang tegangan output sensor (ratiometrik, datasheet XGZP6847A).
const float V_OUT_MIN = 0.5;  // Volt pada tekanan minimum
const float V_OUT_MAX = 4.5;  // Volt pada tekanan maksimum

// Rentang tekanan sensor sesuai varian yang kamu beli (CEK DATASHEET / label).
// Contoh varian ±40 kPa. 1 kPa = 7.50062 mmHg.
const float P_MIN_KPA = -40.0;
const float P_MAX_KPA =  40.0;
const float KPA_TO_MMHG = 7.50062;

// ======= PARAMETER POMPA ====================================================
const int   PUMP_RPM   = 72;
const float ML_PER_REV = 3.9;

// ======= INTERNAL ===========================================================
const unsigned long PERIOD_MS = 100; // 10 Hz
unsigned long lastSend = 0;
float phase = 0;                      // untuk simulasi gelombang (mode dummy)

float readPressureMmHg(int pin) {
  // mV terkalibrasi di kaki ADC (sesudah pembagi tegangan)
  float v_adc = analogReadMilliVolts(pin) / 1000.0;           // Volt di GPIO
  float v_sensor = v_adc * (DIV_R1 + DIV_R2) / DIV_R2;        // Volt asli sensor
  float frac = (v_sensor - V_OUT_MIN) / (V_OUT_MAX - V_OUT_MIN);
  if (frac < 0) frac = 0;
  if (frac > 1) frac = 1;
  float p_kpa = P_MIN_KPA + frac * (P_MAX_KPA - P_MIN_KPA);
  return p_kpa * KPA_TO_MMHG;
}

void setup() {
  Serial.begin(115200);
  delay(300);
#if USE_SENSOR
  analogReadResolution(12);              // 0..4095
  analogSetPinAttenuation(PIN_ART, ADC_11db); // rentang ~0..3.3V
  #if HAS_VEN_SENSOR
  analogSetPinAttenuation(PIN_VEN, ADC_11db);
  #endif
#endif
}

void loop() {
  unsigned long now = millis();
  if (now - lastSend < PERIOD_MS) return;
  lastSend = now;

  float art, ven;
  bool  block = false;

#if USE_SENSOR
  // ---- MODE SENSOR ASLI ----
  art = readPressureMmHg(PIN_ART);
  #if HAS_VEN_SENSOR
  ven = readPressureMmHg(PIN_VEN);
  #else
  ven = 130.0;  // belum ada sensor vena -> nilai tetap (atur sesuai kebutuhan)
  #endif
  // Contoh deteksi sumbatan sederhana: tekanan vena terlalu tinggi.
  block = (ven > 250.0);
#else
  // ---- MODE DUMMY (tes koneksi tanpa sensor) ----
  phase += 0.18;
  art = -100 + 25 * sin(phase)        + random(-30, 30) / 10.0;  // ~ -125..-75
  ven =  130 + 20 * sin(phase * 0.8)  + random(-20, 20) / 10.0;  // ~ +110..+150
  block = false;
#endif

  int   rpm  = PUMP_RPM;
  float flow = PUMP_RPM * ML_PER_REV;

  // Kirim sebagai JSON satu baris.
  Serial.print("{\"art\":");   Serial.print(art, 0);
  Serial.print(",\"ven\":");   Serial.print(ven, 0);
  Serial.print(",\"rpm\":");   Serial.print(rpm);
  Serial.print(",\"flow\":");  Serial.print(flow, 0);
  Serial.print(",\"block\":"); Serial.print(block ? "true" : "false");
  Serial.println("}");
}
