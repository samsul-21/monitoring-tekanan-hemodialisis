/* ──────────────────────────────────────────────────────────────
   espSerial.ts — Jembatan Web Serial API ke ESP32-S3.

   ESP32-S3 mengirim satu objek JSON per baris (diakhiri '\n')
   lewat USB Serial, contoh:
     {"art":-98,"ven":132,"rpm":72,"flow":281,"block":false}

   Modul ini:
     - meminta port serial ke pengguna (Edge/Chrome),
     - membuka port pada baud tertentu (default 115200),
     - membaca stream, memecah per baris, JSON.parse,
     - memanggil onData() untuk tiap sampel yang valid.

   Hanya berjalan di browser yang mendukung Web Serial
   (Chrome / Edge di desktop). Firefox tidak didukung.
   ────────────────────────────────────────────────────────────── */

/** Sensor RPM (AS5600) belum siap. Ubah ke true setelah sensor terpasang dan
 *  terbaca; selama false, RPM & flow dari ESP tidak ditampilkan/direkam. */
export const RPM_SENSOR_READY = false;

/** Laju alir PERKIRAAN tanpa sensor aliran, dari uji laju alir 26 Des 2026
 *  (5 uji PWM + 4 uji PID, metode volume 60 s): |P_arteri| / Q = 0,287 mmHg per mL/min
 *  (simpangan baku 0,009; rentang 0,27–0,30). Hanya berlaku untuk rangkaian uji dan
 *  rentang yang diuji (sekitar −50 s.d. −123 mmHg ≈ 173–417 mL/min). */
export const FLOW_EST_RATIO = 0.287;
export const FLOW_EST_RANGE = { min: 173, max: 417 };
/** Rumus hanya sah saat cairan mengalir normal: PID aktif, motor di atas ambang
 *  berputar (PWM 160) dan belum jenuh (255), serta tekanan sudah mengikuti setpoint.
 *  Motor macet, sumbatan, atau sisi arteri terbuka membuat tekanan jauh dari
 *  setpoint → flow tidak ditampilkan. */
export const FLOW_EST_PWM_MIN = 160;
export const FLOW_EST_BAND = 10; // mmHg dari setpoint
export function estimateFlow(s: EspSample): number | undefined {
  const { art, pwm, pid, sp } = s;
  if (typeof pwm !== "number") return undefined; // firmware lama: status pompa tak diketahui
  if (pwm <= 0) return 0; // pompa mati
  if (!pid || typeof sp !== "number" || typeof art !== "number") return undefined; // hanya mode setpoint (PID)
  if (pwm < FLOW_EST_PWM_MIN || pwm >= 255) return undefined; // motor bisa macet / PID jenuh
  if (Math.abs(art - sp) > FLOW_EST_BAND) return undefined; // belum/tidak mengikuti setpoint
  return -art / FLOW_EST_RATIO;
}

export type EspSample = {
  art?: number; // tekanan arteri (mmHg) — SUDAH terfilter (median+EWMA) di firmware
  ven?: number; // tekanan vena (mmHg) — SUDAH terfilter di firmware
  artRaw?: number; // tekanan arteri mentah (pra-EWMA) untuk tampilan sinyal
  venRaw?: number; // tekanan vena mentah (pra-EWMA) untuk tampilan sinyal
  rpm?: number; // RPM pompa
  flow?: number; // laju alir (mL/min)
  block?: boolean; // deteksi sumbatan pipa
  limVen?: number; // batas alarm vena (mmHg) yang sedang dipakai firmware
  btn?: string; // event: "start" | "stop" | "emergency" | "reset" | "watchdog"
  net?: EspNetInfo; // status WiFi ESP (balasan perintah 'N' / saat berubah)
  pwm?: number; // PWM pompa saat ini (0 bila pompa mati)
  pid?: number; // 1 = kendali PID aktif di firmware
  sp?: number; // setpoint PID aktif di firmware (mmHg)
};

/** Status WiFi ESP: "sta" = ikut router, "ap" = hotspot ESP sendiri. */
export type EspNetInfo = {
  mode: "sta" | "ap" | "connecting";
  ssid: string;
  ip: string;
  host: string;
  rssi: number;
  clients: number;
  saved: boolean; // ada WiFi router tersimpan
};

export type EspSerialHandle = {
  disconnect: () => Promise<void>;
  getInfo: () => { usbVendorId?: number; usbProductId?: number };
  /** Kirim perintah 1 karakter ke ESP (lihat daftar di firmware):
   *  '1'/'0' stream on/off · 'B'/'b' buzzer · 'K'/'k' pompa · 'H' sinyal hidup ·
   *  'T<mmHg>;' batas alarm vena · '?' status */
  send: (cmd: string) => Promise<void>;
};

export function isWebSerialSupported(): boolean {
  return typeof navigator !== "undefined" && "serial" in navigator;
}

type ConnectOptions = {
  baudRate?: number;
  onData: (s: EspSample) => void;
  /** dipanggil saat koneksi tertutup (manual atau karena error/cabut) */
  onClose?: (err?: unknown) => void;
  /** Port yang sudah dipilih (dari dropdown). Bila kosong → tampilkan dialog browser. */
  port?: SerialPortLike;
};

/** Satu entri port untuk dropdown di UI. */
export type EspPort = {
  port: SerialPortLike;
  label: string;
};

/** Beri nama port dari VID/PID (Web Serial tak membuka nomor COM). */
function labelPort(p: SerialPortLike, idx: number): string {
  try {
    const info = p.getInfo();
    const vid = info.usbVendorId;
    const known: Record<number, string> = {
      0x1a86: "CH34x (UART)",
      0x10c4: "CP210x (UART)",
      0x0403: "FTDI (UART)",
      0x303a: "ESP32 USB",
    };
    const name =
      vid != null ? known[vid] ?? "USB 0x" + vid.toString(16).toUpperCase() : "Serial";
    return `${name} · Port ${idx + 1}`;
  } catch {
    return `Port ${idx + 1}`;
  }
}

// navigator.serial belum ada di lib DOM default TS → cast ke any.
function getSerial() {
  return (navigator as unknown as {
    serial: {
      requestPort: () => Promise<SerialPortLike>;
      getPorts: () => Promise<SerialPortLike[]>;
    };
  }).serial;
}

/** Daftar port yang SUDAH pernah diizinkan (tanpa memunculkan dialog browser). */
export async function listAuthorizedPorts(): Promise<EspPort[]> {
  if (!isWebSerialSupported()) return [];
  try {
    const ports = await getSerial().getPorts();
    return ports.map((p, i) => ({ port: p, label: labelPort(p, i) }));
  } catch {
    return [];
  }
}

/** Minta izin port BARU (ini yang memunculkan dialog browser — sekali saja). */
export async function requestNewPort(): Promise<SerialPortLike> {
  if (!isWebSerialSupported()) {
    throw new Error(
      "Browser ini tidak mendukung Web Serial. Gunakan Chrome atau Microsoft Edge versi desktop.",
    );
  }
  return getSerial().requestPort();
}

export async function connectEsp(
  opts: ConnectOptions,
): Promise<EspSerialHandle> {
  if (!isWebSerialSupported()) {
    throw new Error(
      "Browser ini tidak mendukung Web Serial. Gunakan Chrome atau Microsoft Edge versi desktop.",
    );
  }

  // Pakai port dari dropdown bila ada; kalau tidak, baru munculkan dialog browser.
  const port = opts.port ?? (await getSerial().requestPort());
  await port.open({ baudRate: opts.baudRate ?? 115200 });

  // Writer untuk kirim perintah ke ESP (buzzer/relay/start-stop).
  const encoder = new TextEncoder();
  let writer: WritableStreamDefaultWriter<Uint8Array> | null = null;
  try {
    writer = port.writable?.getWriter() ?? null;
  } catch {
    writer = null;
  }
  const send = async (cmd: string) => {
    if (!writer) return;
    try {
      await writer.write(encoder.encode(cmd));
    } catch {
      /* port tertutup / dicabut → abaikan */
    }
  };

  let keepReading = true;
  const decoder = new TextDecoderStream();
  const readableClosed = port
    .readable!.pipeTo(decoder.writable)
    .catch(() => {
      /* diabaikan saat port ditutup / dicabut */
    });
  const reader = decoder.readable.getReader();

  let buffer = "";
  (async () => {
    try {
      while (keepReading) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += value;

        let nl: number;
        while ((nl = buffer.indexOf("\n")) >= 0) {
          const line = buffer.slice(0, nl).trim();
          buffer = buffer.slice(nl + 1);
          if (!line || line[0] !== "{") continue; // ACK / rekam mentah "D,..." → lewati
          try {
            const obj = JSON.parse(line) as EspSample;
            opts.onData(obj);
          } catch {
            /* baris rusak / bukan JSON → lewati */
          }
        }
        // jaga buffer agar tidak membengkak jika tidak ada newline
        if (buffer.length > 4096) buffer = buffer.slice(-1024);
      }
    } catch (err) {
      // biasanya terjadi saat kabel dicabut
      opts.onClose?.(err);
    }
  })();

  const disconnect = async () => {
    keepReading = false;
    try {
      if (writer) {
        writer.releaseLock();
        writer = null;
      }
    } catch {
      /* noop */
    }
    try {
      await reader.cancel();
    } catch {
      /* noop */
    }
    try {
      reader.releaseLock();
    } catch {
      /* noop */
    }
    try {
      await readableClosed;
    } catch {
      /* noop */
    }
    try {
      await port.close();
    } catch {
      /* noop */
    }
    opts.onClose?.();
  };

  return {
    disconnect,
    getInfo: () => {
      try {
        return port.getInfo();
      } catch {
        return {};
      }
    },
    send,
  };
}

/* Tipe minimal Web Serial (subset yang dipakai) agar TS tenang. */
interface SerialPortLike {
  open: (opts: { baudRate: number }) => Promise<void>;
  close: () => Promise<void>;
  readable: ReadableStream<Uint8Array> | null;
  writable: WritableStream<Uint8Array> | null;
  getInfo: () => { usbVendorId?: number; usbProductId?: number };
}
