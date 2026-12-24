# GUI Monitoring Tekanan Hemodialisis

Dashboard web untuk prototipe monitoring tekanan *arterial* dan *venous* pada simulator sirkuit hemodialisis. GUI terhubung ke ESP32-S3 melalui **Web Serial** dengan kabel USB, menampilkan tekanan secara *real-time*, mengendalikan pompa, dan merekam data sesi.

Dibuat dengan Vite, React, dan Tailwind. Tampilan awalnya berasal dari templat Figma *Medical Monitoring Dashboard (Community)*.

## Versi online

**https://samsul-21.github.io/monitoring-tekanan-hemodialisis/**

Dibangun dan dipasang otomatis oleh GitHub Actions (`.github/workflows/pages.yml`) setiap ada *push* yang mengubah folder `gui/`. Di versi ini koneksi ke ESP32-S3 hanya lewat kabel USB (Web Serial), karena browser memblokir koneksi WiFi `ws://` dari halaman HTTPS. Internet hanya dipakai untuk memuat tampilan.

## Menjalankan

```bash
npm install
npm run dev        # server pengembangan
npm run build      # hasil build ke folder dist/
```

1. Buka alamat yang tampil di terminal dengan **Chrome atau Edge desktop**. Web Serial tidak tersedia di Firefox dan Safari.
2. Tekan **Hubungkan ESP32**, lalu pilih port ESP32-S3.
3. Tutup Serial Monitor atau program lain yang memakai port tersebut, karena satu port hanya bisa dipakai satu program.

### Lewat WiFi

GUI yang sama juga tertanam di firmware ESP:

1. Sambungkan laptop/HP ke hotspot **`Hemodialisis-PA`** (password bawaan `hemodialisis`), atau ke WiFi router yang sama dengan ESP.
2. Buka **http://192.168.4.1** (hotspot) atau **http://hemodialisis.local**. GUI langsung tersambung lewat WiFi dan menyambung ulang bila sempat putus.
3. Panel **WiFi** di header menampilkan mode dan IP ESP, serta untuk menyimpan WiFi router dan mengganti password hotspot.

Dari `npm run dev` (http://localhost) tombol **WiFi** juga bisa dipakai bila laptop satu jaringan dengan ESP.

## Tab

| Tab | Fungsi |
|---|---|
| **Hemodialysis Monitor** | Biodata pasien, parameter sesi dan batas alarm, Start/Stop/Emergency, grafik tekanan, Mode Purge, dan log kejadian |
| **Patient Monitoring** | Ringkasan tekanan langsung dari sensor (tanpa harus menjalankan pompa), status sistem, hasil sesi, serta ekspor CSV dan PDF |

## Fitur

- **Tekanan *real-time***: grafik menampilkan dua garis, yaitu sinyal setelah *Median Filter* (`artRaw`/`venRaw`, tipis) dan sinyal akhir setelah EWMA (`art`/`ven`, tebal). Filter dijalankan di firmware, dan GUI tidak memfilter ulang data dari ESP.
- **Label sumber data**: setiap panel menampilkan **LIVE sensor** bila data berasal dari ESP, atau **Simulasi** bila GUI berjalan tanpa perangkat.
- **Mode Purge**: menjalankan pompa di luar sesi untuk mengosongkan selang. Kecepatan 30–100 %, mode *pulse* (hentak nyala-mati), dan berhenti otomatis setelah durasi yang dipilih (bawaan 30 detik).
- **Kendali pompa**: panel *Manual* (PWM 0–255, bisa diubah saat sesi) atau *PID* (setpoint tekanan *arterial*, Kp, Ki, Kd, batas PWM; parameter bisa diterapkan saat sesi). Garis setpoint tampil pada grafik *arterial*; PWM, mode, dan setpoint ikut tersimpan di CSV/PDF.
- **Mode Uji PWM**: centang di panel Purge untuk menjalankan pompa pada PWM tertentu (0–255, bisa diubah saat berjalan, maks. 600 detik) sambil menampilkan tekanan *live* tanpa mode *pulse*.
- **Sensor kecepatan**: `RPM_SENSOR_READY = false` di `src/app/lib/espSerial.ts`. Selama sensor belum dipasang, RPM dan laju alir ditampilkan "tidak diukur" dan kolomnya kosong saat ekspor.

## Pengaman

| Kondisi | Tindakan |
|---|---|
| Tekanan *venous* melewati batas alarm | GUI menghentikan pompa dan membunyikan alarm. Batas dikirim ke firmware (`T<mmHg>;`); firmware menandai `block` pada data. |
| Data sensor berhenti lebih dari 2 detik | Sesi dihentikan |
| Kabel USB terlepas | Sesi dihentikan, status koneksi berubah menjadi terputus |
| GUI tidak merespons | GUI mengirim *heartbeat* `H` setiap 1 detik. Firmware mematikan pompa bila *heartbeat* hilang lebih dari 3 detik. |

## Komunikasi dengan ESP32-S3

- Serial 115200 baud, satu JSON per baris, 10 kali per detik:
  `{"art":..,"ven":..,"artRaw":..,"venRaw":..,"rpm":..,"flow":..,"limVen":..,"block":..}`
- Event tombol fisik dari ESP: `{"btn":"start"|"stop"|"emergency"|"reset"}`
- Perintah yang dikirim GUI:

| Perintah | Fungsi |
|---|---|
| `1` / `0` | Mulai / hentikan aliran data |
| `K` / `k` | Pompa nyala / mati |
| `B` / `b` | Buzzer nyala / mati |
| `V<0..255>` | Kecepatan pompa (PWM). Saat sesi dimulai GUI mengirim `V255`. |
| `H` | *Heartbeat* |
| `T<mmHg>;` | Batas alarm *venous* |
| `W<ssid>\t<password>\n` / `A<password>\n` / `N` | Atur WiFi router / password hotspot / minta status jaringan |

Jalur USB ada di `src/app/lib/espSerial.ts`, jalur WiFi di `src/app/lib/espWs.ts`, dan keduanya dikelola `src/app/lib/espContext.tsx`. Logika sesi, alarm, dan purge ada di `src/app/components/HemodialysisMonitor.tsx`.

## Struktur

| Lokasi | Isi |
|---|---|
| `src/app/App.tsx` | Tata letak, tab, dan tab Patient Monitoring |
| `src/app/components/HemodialysisMonitor.tsx` | Tab Hemodialysis Monitor: sesi, alarm, grafik, purge |
| `src/app/components/EspControls.tsx` | Tombol USB / WiFi / Putuskan dan panel pengaturan WiFi |
| `src/app/lib/` | Koneksi serial, konteks ESP dan sesi, bunyi alarm, pewaktu |
| `firmware/esp32s3_hemodialisis/` | Firmware versi lama. Firmware yang dipakai ada di folder `firmware/` pada akar repo. |
