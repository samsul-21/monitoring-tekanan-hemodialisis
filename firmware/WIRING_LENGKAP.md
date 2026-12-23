# Wiring Lengkap Antar Pin — Monitor Hemodialisis

Acuan: PCB `Hemodialisis_N16R8.kicad_pcb`, `main.cpp` (bagian `#define`), pinout
`esp 32 s3 devkit1 n6r8.jpg`, datasheet ADS1220 / XGZP6847A / AS5600 /
ESP32-S3-DevKitC-1, dan foto modul. Belum diuji pada perangkat fisik.

## 0. WAJIB dibereskan sebelum power ON

| # | Temuan | Tindakan |
|---|--------|----------|
| 1 | PCB J10/J11 pin 1 = **3V3**, dan PCB **tidak punya pembagi tegangan**. Dokumen memakai sensor 5 V. | Ambil 5 V sensor dari net +5V, pasang divider di luar PCB. **J10/J11 pin 1 dibiarkan kosong.** |
| 2 | Header L298N_CTRL (J5) urutannya IN1,IN2,IN3,IN4,ENA,ENB. Modul L298N: ENA,IN1,IN2,IN3,IN4,ENB. | Kabel **tidak boleh lurus 1:1**. Ikuti tabel §4. |
| 3 | Jumper ENA dan ENB masih terpasang di foto modul L298N. | **Lepas** keduanya. Kabel ke pin sinyal ENA/ENB, bukan ke pin 5 V jumper. |
| 4 | Pin CLK ADS1220 tidak tersambung di PCB. Datasheet: CLK ke DGND bila memakai osilator internal. | Ukur CLK–DGND. Jika bukan 0 Ω / pull-down, jumper CLK ke DGND. |
| 5 | File datasheet sensor bernama `...010kpg`, dokumen menyebut 200KPG dan 100KPGN. | Cek marking/nota pembelian. Sensor 010KPG hanya 0–10 kPa (±75 mmHg), batas lebih 2×. Cek juga akhiran `33` (versi 3,3 V). |
| 6 | Modul `as5600.jpeg` adalah sensor sudut I2C, bukan hall pulsa. | Wiring §7. Firmware RPM harus diubah. |
| 7 | README dan komentar atas `main.cpp` masih memakai SPI GPIO 4–8. | **Jangan diikuti.** GPIO 4–7 di PCB menuju L298N. |
| 8 | DevKitC-1: sumber daya USB, pin 5V, dan 3V3 bersifat *mutually exclusive*. | Jangan beri 5 V dari buck bersamaan dengan USB, kecuali jalur 5 V USB diputus atau diverifikasi aman dari skematik board. |

## 1. Daya

PSU Spitze S-60W-5A (12 V, 5 A). Sisi AC 220 V: L, N, PE sesuai **label terminal**, bukan warna kabel. Pasang sekring dan tutup terminal.

| Dari | Ke |
|------|----|
| PSU V+ | PCB J1 pin 1 (+12V) |
| PSU V− | PCB J1 pin 2 (GND) |
| J2 pin 1 (+12V) | MP1584 IN+ |
| J2 pin 2 (GND) | MP1584 IN− |
| MP1584 OUT+ | J2 pin 3 (+5V) |
| MP1584 OUT− | J2 pin 4 (GND) |
| J6 pin 1 (+12V) | L298N terminal +12V |
| J6 pin 2 (GND) | L298N terminal GND |

**Setel MP1584 ke 5,00 V dengan multimeter sebelum OUT disambung.**
Terminal "+5V" L298N dibiarkan kosong (jumper regulator 5V-EN tetap terpasang).

## 2. ESP32-S3 DevKitC-1 (posisi pin dihitung dari sisi antena)

| Pin header | GPIO | Net | Tujuan |
|-----------|------|-----|--------|
| J1-1, J1-2 | 3V3 | +3V3 | ADS1220, J10/J11, AS5600 |
| J1-4 | 4 | IN1 | L298N IN1 |
| J1-5 | 5 | IN2 | L298N IN2 |
| J1-6 | 6 | IN3 | L298N IN3 |
| J1-7 | 7 | IN4 | L298N IN4 |
| J1-8 | 15 | ENA | L298N ENA |
| J1-9 | 16 | ENB | L298N ENB |
| J1-10 | 17 | RELAY_IN | Relay IN |
| J1-11 | 18 | BUZZ | Buzzer |
| J1-12 | 8 | (kabel) | AS5600 SDA |
| J1-15 | 9 | (kabel) | AS5600 SCL |
| J1-16 | 10 | CS | ADS1220 CS |
| J1-17 | 11 | MOSI | ADS1220 MOSI |
| J1-18 | 12 | SCLK | ADS1220 SCLK |
| J1-19 | 13 | MISO | ADS1220 MISO |
| J1-20 | 14 | DRDY | ADS1220 DRDY |
| J1-21 | 5V | +5V | dari buck (lihat §0 no. 8) |
| J1-22, J3-1, J3-21, J3-22 | GND | GND | ground bersama |
| J3-4 | 1 | (kabel) | Tombol Start/Stop |
| J3-5 | 2 | (kabel) | Tombol Emergency |
| J3-8 | 40 | LED3 | LED alarm |
| J3-9 | 39 | LED2 | LED cadangan |
| J3-10 | 38 | LED1 | LED RUN |
| J3-18 | 21 | (kabel) | Tombol Reset (opsional, lihat §6) |

- GPIO38 pada board **v1.1** (seperti gambar) juga menggerakkan RGB LED onboard.
- Hindari GPIO 35–37 (PSRAM octal), 0/3/45/46 (strapping), 19/20 (USB), 43/44 (UART).

## 3. Modul ADS1220

| Pin modul | Pin chip (TSSOP) | Sambung ke |
|-----------|------------------|------------|
| DRDY | 14 | GPIO14 |
| MISO | 15 (DOUT/DRDY) | GPIO13 |
| MOSI | 16 (DIN) | GPIO11 |
| SCLK | 1 | GPIO12 |
| CS | 2 | GPIO10 |
| CLK | 3 | DGND (§0 no. 4) |
| DVDD | 13 | 3V3 |
| DGND | 4 | GND |
| AIN0 | 11 | titik tengah divider VENA |
| AIN1 | 10 | titik tengah divider ARTERI |
| AIN2 | 7 | kosong |
| AIN3 | 6 | kosong |
| REFN0 | 8 | GND (sesuai PCB) |
| REFP0 | 9 | 3V3 (sesuai PCB; firmware memakai referensi internal) |
| AVDD | 12 | 3V3 |
| AGND | 5 (AVSS) | GND |

Datasheet: kapasitor ≥100 nF di AVDD dan DVDD; resistor seri 47 Ω pada jalur digital disarankan (tidak ada di PCB).

## 4. L298N (HW-095) dan motor pompa

| PCB J5 | Net | Pin modul L298N | GPIO |
|--------|-----|-----------------|------|
| 1 | IN1 | IN1 | 4 |
| 2 | IN2 | IN2 | 5 |
| 3 | IN3 | IN3 | 6 |
| 4 | IN4 | IN4 | 7 |
| 5 | ENA | ENA | 15 |
| 6 | ENB | ENB | 16 |

| L298N | Ke |
|-------|----|
| OUT1 | motor kabel A |
| OUT2 | motor kabel B (arah terbalik: tukar A/B) |
| OUT3, OUT4 | kosong (motor cadangan) |

L298N menjatuhkan tegangan kira-kira 2 V, sehingga motor 12 V tidak mendapat 12 V penuh. Kalibrasi flow pada kondisi ini.

## 5. Sensor tekanan XGZP6847A

Datasheet DIP-6: 1 N/C, 2 N/C, **3 Vss**, **4 Vdd**, **5 OUT**, 6 N/C. N/C dibiarkan terbuka.

Modul breakout di foto hanya punya 3 pin header. **Urutannya belum diketahui**: telusuri dengan multimeter (continuity) dari kaki sensor 3, 4, 5 ke header.

| Sensor | VENA | ARTERI |
|--------|------|--------|
| kaki 4 (Vdd) | +5V | +5V |
| kaki 3 (Vss) | J10 pin 3 (GND) | J11 pin 3 (GND) |
| kaki 5 (OUT) | 15 kΩ → J10 pin 2 (AIN0) | 15 kΩ → J11 pin 2 (AIN1) |
| resistor 10 kΩ | J10 pin 2 ↔ J10 pin 3 | J11 pin 2 ↔ J11 pin 3 |
| J10/J11 pin 1 (3V3) | kosong | kosong |

```
Vdd +5V ── kaki4 [SENSOR] kaki5 ──[15k]──┬── AIN (J10/J11 pin 2)
                  kaki3                [10k]
                    └────────────────────┴── GND (J10/J11 pin 3)
```

+5V diambil dari net J2 pin 3. 4,5 V × 0,4 = 1,80 V (< 2,048 V).
Datasheet: media tekanan hanya udara kering. Pakai transducer protector dan jaga agar cairan tidak mencapai sensor.

## 6. Relay, buzzer, LED, tombol

| Komponen | Pin | Ke |
|----------|-----|----|
| Relay (SRD-05VDC) | VCC | J9 pin 1 (+5V) |
| | GND | J9 pin 2 |
| | IN | J9 pin 3 (GPIO17) |
| | COM / NO / NC | sesuai beban (belum ditentukan di dokumen) |
| Buzzer BZ1 | + / − | GPIO18 / GND |
| LED1/2/3 | anoda | GPIO38/39/40 lewat R7/R8/R9 (PCB: kode 242 = 2,4 kΩ, bukan 220 Ω) |
| | katoda | GND |
| Tombol Start/Stop | 2 kaki | GPIO1 dan GND |
| Tombol Emergency | 2 kaki | GPIO2 dan GND |
| Tombol Reset (OPSIONAL) | 2 kaki | GPIO21 dan GND |

- Buzzer langsung ke GPIO: ukur arusnya. Bila buzzer aktif dan arusnya besar, pakai transistor.
- Modul relay 5 V dengan sinyal 3,3 V: uji ON **dan** OFF.
- Tombol emergency ini hanya lewat software. Untuk keselamatan, tambahkan pemutus fisik pada jalur 12 V motor.
- **Tombol Reset (GPIO21) OPSIONAL — tidak dipakai di hardware ini.** Reset setelah EMERGENCY dilakukan lewat GUI (tombol "Reset & Mulai Ulang"). Firmware dibiarkan apa adanya: pin GPIO21 `INPUT_PULLUP` sehingga aman bila tidak tersambung (tidak false-trigger). Cadangan reset tanpa GUI: jumper GPIO21 ke GND sesaat. Catatan: bila EMG ditekan saat GUI terputus, buzzer hanya bisa dimatikan via GUI atau matikan daya.

## 7. AS5600 (HW-903) untuk RPM

| Pin modul | Ke |
|-----------|----|
| VCC | 3V3 |
| GND | GND |
| DIR | GND |
| SDA | GPIO8 |
| SCL | GPIO9 |
| OUT, GPO | kosong |

- Mode 3,3 V: datasheet mewajibkan VDD5V (kaki IC 1) dan VDD3V3 (kaki IC 2) disatukan. Cek continuity pada modul.
- Perlu magnet **diametrik** di ujung poros, sejajar tengah IC.
- Firmware sudah memakai pembacaan sudut I2C AS5600 (`getAngularSpeed(AS5600_MODE_RPM)`), bukan hitung pulsa.
- Pin I2C sesuai PCB & firmware: **SDA=GPIO8, SCL=GPIO9**. (GPIO21 dipakai untuk Tombol Reset, bukan SCL.)

## 8. Urutan uji

1. Tanpa ESP/sensor: ukur 12 V, lalu setel 5,00 V.
2. Cek tidak ada short 5V–GND, 3V3–GND, 5V–3V3.
3. ESP + ADS1220: Serial harus menampilkan `Register0 = 0x81`.
4. Sensor satu per satu: diam, VENA ≈ 0,5 V (AIN ≈ 0,2 V); ARTERI 100KPGN ≈ 4,5 V (AIN ≈ 1,8 V) pada tekanan atmosfer.
5. L298N + motor, terakhir relay dan tombol.

> Catatan: tabel uji di README menyebut semua sensor ≈ 0,5 V saat diam. Itu **salah untuk 100KPGN**.
