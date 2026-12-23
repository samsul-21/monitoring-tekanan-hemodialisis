# PCB Hemodialisis_N16R8

PCB yang dipakai pada prototipe monitoring tekanan hemodialisis. Dibuat dengan KiCad dan berfungsi sebagai papan induk modul: ESP32-S3-DevKitC-1 N16R8, modul ADS1220, dan modul step-down MP1584 dipasang langsung di papan. Sensor, driver motor, relai, LED, dan tombol disambung lewat konektor.

| Data | Nilai |
|---|---|
| Ukuran papan | ±97 × 78,5 mm |
| Lapisan tembaga | 2 (F.Cu, B.Cu) |
| Lubang pemasangan | 4 × M3 (H1–H4) |
| Komponen pasif | SMD 1206 |
| ERC | 0 error, 0 peringatan |
| DRC | 0 error, 0 pad tak tersambung; 15 peringatan (footprint berbeda dengan pustaka, silkscreen bertumpuk) |

## Isi folder

| File / folder | Isi |
|---|---|
| `Hemodialisis_N16R8.kicad_sch` | Skematik |
| `Hemodialisis_N16R8.kicad_pcb` | Tata letak PCB |
| `Hemodialisis_N16R8.kicad_pro` | File proyek KiCad |
| `*.drl` | File drill (PTH dan NPTH) |
| `Plot_PDF/` | Plot per lapisan: tembaga, *solder mask*, dan *silkscreen* depan/belakang |
| `cetak/` | File cetak untuk pembuatan PCB (tembaga, *silkscreen*, gerber drill) |
| `render3D_perspektif.png`, `render3D_top.png` | Render 3D |
| `modules.kicad_sym`, `modules.pretty/` | Simbol dan footprint ESP32-S3-DevKitC-1 dan ADS1220 |
| `tambahan.kicad_sym`, `tambahan.pretty/` | Simbol dan footprint tambahan: MP1584 dan AS5600 (HW-993) |
| `logo elka.kicad_mod`, `logo-pens.kicad_mod` | Logo pada *silkscreen* |
| `DRC.rpt`, `ERC.rpt` | Laporan pemeriksaan desain |

Buka `Hemodialisis_N16R8.kicad_pro` dengan KiCad. Pustaka `modules` dan `tambahan` sudah terdaftar di `sym-lib-table` dan `fp-lib-table` proyek, jadi tidak perlu ditambahkan manual.

## Konektor

| Ref | Nama | Jenis | Fungsi |
|---|---|---|---|
| J1 | PWR_IN_12V | Terminal 5,08 mm, 2 pin | Masukan 12 V dari PSU |
| J6 | L298N_PWR | Terminal 5,08 mm, 2 pin | Daya 12 V ke L298N, melalui kontak relai |
| J2 | BUCK_MP1584 | Footprint modul | MP1584, 12 V ke 5 V |
| J5 | L298N_CTRL | Header 2,54 mm, 6 pin | IN1–IN4, ENA, ENB ke L298N |
| J9 | RELAY | Header 2,54 mm, 3 pin | Modul relai (VCC, GND, IN) |
| J10 | SENSOR1 | JST-XH 3 pin | Sensor tekanan (5 V, GND, OUT) |
| J11 | SENSOR2 | JST-XH 3 pin | Sensor tekanan (5 V, GND, OUT) |
| J12 | AS5600_JST | JST-XH 4 pin | +3V3, GND, SDA (GPIO 8), SCL (GPIO 9). Disiapkan untuk sensor kecepatan, saat ini kosong. |
| J13 | BTN_EXT | JST-XH 4 pin | GND, Start-Stop (GPIO 1), Emergency (GPIO 2), Reset (GPIO 21) |
| J14 | LED_JST | JST-XH 4 pin | LED1/LED2/LED3 (GPIO 38/39/40) dan GND |
| BZ1 | Buzzer | 12 mm | Alarm (GPIO 18) |
| U1 | ESP32-S3-DEVKITC-1-N16R8 | Modul | Mikrokontroler |
| U2 | ADS1220_Module | Modul | ADC 24-bit (SPI) |

Kanal sensor yang terhubung ke AIN0 (vena) dan AIN1 (arteri) dapat dilihat pada skematik (net `VENA_RAW` dan `ARTERI_RAW`).

## Komponen pasif

| Ref | Nilai | Fungsi |
|---|---|---|
| R10, R11 / R12, R13 | 15 kΩ / 10 kΩ | Pembagi tegangan keluaran sensor (0,5–4,5 V menjadi 0,2–1,8 V di ADS1220) |
| R7, R8, R9 | 242 Ω | Resistor LED indikator |
| R1–R6 | 10 kΩ | Lihat skematik |
| C1–C4 | 100 nF | Lihat skematik |

Pin ESP32-S3 lengkap ada di [`firmware/README.md`](../../firmware/README.md).
