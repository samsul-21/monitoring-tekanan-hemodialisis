# Monitoring Tekanan Darah pada Proses Hemodialisis

Prototipe *simulator* sirkuit ekstrakorporeal untuk memantau tekanan **arterial** dan **venous** secara *real-time*. Tekanan dibaca dengan ADC 24-bit ADS1220, difilter dengan **Median Filter** dan **Exponential Weighted Moving Average (EWMA)**, lalu ditampilkan di GUI berbasis web.

Repo ini berisi rancangan Proyek Akhir D4 Teknik Elektronika PENS.

> Alat ini adalah prototipe untuk pengujian di laboratorium dan bukan perangkat medis. Batas alarm dapat diatur dan tidak ditujukan untuk keputusan klinis.

## Struktur

| Folder | Isi |
|---|---|
| [`firmware/`](firmware) | Firmware ESP32-S3 (PlatformIO, Arduino). Membaca sensor, memfilter, menjalankan pengaman pompa, dan mengirim JSON melalui serial. |
| [`gui/`](gui) | Dashboard web (Vite + React + Web Serial). Menampilkan tekanan, alarm, sesi, dan ekspor CSV/PDF. |
| [`pcb/Hemodialisis_N16R8/`](pcb/Hemodialisis_N16R8) | PCB yang digunakan pada prototipe: skematik dan PCB KiCad, beserta file drill, plot PDF, render 3D, dan pustaka simbol/footprint tambahan. |
| [`mekanik/chamber_RevC/`](mekanik/chamber_RevC) | Wadah cairan revisi C: gambar 2D (DXF/PDF), model 3D (STL/OBJ), dan pratinjau. |
| [`dokumentasi/blok_diagram_flowchart/`](dokumentasi/blok_diagram_flowchart) | Blok diagram, flowchart, dan diagram *wiring*. |

## Perangkat keras

| Bagian | Komponen |
|---|---|
| Mikrokontroler | ESP32-S3-DevKitC-1 N16R8 |
| ADC | ADS1220 24-bit (SPI), referensi internal 2,048 V |
| Sensor *venous* | XGZP6847A 200KPG (0 sampai 200 kPa) pada AIN0 |
| Sensor *arterial* | XGZP6847A 100KPGN (−100 sampai 0 kPa) pada AIN1 |
| Pembagi tegangan | 15 kΩ / 10 kΩ per kanal (keluaran sensor 0,5 sampai 4,5 V) |
| Pompa | Pompa peristaltik Kamoer 12 V melalui L298N dan relai daya |
| Catu | PSU 12 V 5 A, MP1584 step-down ke 5 V |

### Pin ESP32-S3 (sesuai PCB)

| Fungsi | GPIO |
|---|---|
| ADS1220 CS / MOSI / SCLK / MISO / DRDY | 10 / 11 / 12 / 13 / 14 |
| L298N IN1 / IN2 / ENA (pompa) | 4 / 5 / 15 |
| L298N IN3 / IN4 / ENB | 6 / 7 / 16 |
| Relai daya pompa | 17 |
| Buzzer | 18 |
| LED RUN / STANDBY / ALARM | 38 / 39 / 40 |
| Tombol Start-Stop / Emergency / Reset | 1 / 2 / 21 |
| Konektor J12 (cadangan, I2C) | SDA 8, SCL 9 |

Rincian pin lengkap ada di [`firmware/README.md`](firmware/README.md).

## Firmware

```bash
cd firmware
pio run -t upload        # board esp32-s3-devkitc-1
```

- Pengolahan sinyal: 7 sampel ADS1220 (330 SPS), median, lalu EWMA α = 0,2. Data dikirim 10 kali per detik.
- Keluaran serial (115200 baud), satu JSON per baris:
  `{"art":..,"ven":..,"artRaw":..,"venRaw":..,"rpm":..,"flow":..,"limVen":..,"block":..}`
  `artRaw`/`venRaw` adalah hasil median sebelum EWMA.
- Pengaman: bila tekanan *venous* melewati batas, firmware menandai `block` dan GUI menghentikan pompa. Firmware sendiri mematikan pompa bila sinyal *heartbeat* dari GUI hilang lebih dari 3 detik atau tombol Emergency ditekan.

| Perintah | Fungsi |
|---|---|
| `1` / `0` | Mulai / hentikan aliran data |
| `K` / `k` | Pompa nyala / mati |
| `R` / `r` | Relai nyala / mati |
| `B` / `b` | Buzzer nyala / mati |
| `V<0..255>` | Kecepatan pompa (PWM) |
| `H` | *Heartbeat* dari GUI |
| `T<mmHg>;` | Batas alarm *venous* |
| `X` | Mode rekam mentah ON/OFF: ±83 baris/detik `D,<ms>,<Vvena>,<Varteri>` (tegangan OUT sensor tanpa filter); JSON berhenti selama mode ini |
| `W<ssid>\t<password>\n` | Simpan WiFi router lalu sambung; `W\n` = lupakan (pakai hotspot ESP) |
| `A<password>\n` | Ganti password hotspot ESP (min. 8 karakter) |
| `N` | Status jaringan → `{"net":{...}}` |
| `C<sp>,<Kp>,<Ki>,<Kd>,<min>,<max>;` | Kendali PID kecepatan pompa terhadap tekanan *arterial* (setpoint mmHg, batas PWM) |
| `c` | Kembali ke PWM manual (perintah `V` juga mematikan PID) |
| `?` | Status |

### USB dan WiFi

Data dan perintah sama di kedua jalur. Saat menyala, ESP mencoba WiFi router yang tersimpan selama 10 detik. Bila gagal atau belum diatur, ESP membuat hotspot sendiri:

| | Hotspot ESP | Lewat router |
|---|---|---|
| Nama WiFi | `Hemodialisis-PA` (password bawaan `hemodialisis`) | WiFi yang disimpan dengan perintah `W` |
| Alamat GUI | http://192.168.4.1 | http://hemodialisis.local atau IP dari router |

- GUI tertanam di flash ESP dan disajikan oleh web server; data lewat WebSocket `ws://<alamat>/ws`.
- Bila WiFi router putus lebih dari 20 detik, ESP pindah ke hotspot sendiri.
- Pengaman *heartbeat* juga berlaku untuk WiFi: koneksi putus lebih dari 3 detik saat pompa jalan → pompa berhenti.
- **Ganti password hotspot** (panel WiFi di GUI atau perintah `A`) sebelum alat dipakai di tempat umum, karena password bawaan tercantum di repo ini.
- Setelah GUI diubah, tanam ulang ke firmware: `cd gui && npm run build`, lalu `cd firmware && python tools/embed_gui.py ../gui/dist`, kemudian upload ulang.

## GUI

Versi *online* (otomatis diperbarui tiap ada perubahan di folder `gui/`): **https://samsul-21.github.io/monitoring-tekanan-hemodialisis/**. Buka dengan Chrome/Edge desktop dan sambungkan ESP32-S3 lewat kabel USB. Versi *online* ini tidak bisa memakai WiFi karena browser memblokir koneksi `ws://` dari halaman HTTPS; untuk WiFi buka GUI langsung dari ESP (lihat *USB dan WiFi*).

```bash
cd gui
npm install
npm run dev
```

Buka alamat yang tampil di terminal dengan peramban berbasis Chromium (Chrome/Edge), karena Web Serial hanya tersedia di sana. Tekan **Hubungkan** dan pilih port ESP32-S3.

## Status pengembangan

- Sensor kecepatan pompa (AS5600) belum dipasang, sehingga RPM dan laju alir tidak diukur.
- Kendali PID belum diterapkan. Pompa berjalan *open-loop* dengan PWM tetap.
- Sensor *venous* rusak pada uji perangkat keras 22–23 Desember 2026 dan sedang menunggu penggantian.
