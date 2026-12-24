/* ──────────────────────────────────────────────────────────────
   espWs.ts — Jalur WiFi ke ESP32-S3 (WebSocket ws://<host>/ws).

   Data & perintah identik dengan jalur USB (espSerial.ts): satu JSON
   per pesan, perintah teks yang sama (1/0, K/k, V, H, T, ...).

   Batasan browser: halaman HTTPS (mis. GitHub Pages) tidak boleh membuka
   ws:// ke alamat lokal (mixed content). WiFi hanya bisa dipakai bila GUI
   dibuka lewat http:// — dari ESP sendiri (http://hemodialisis.local /
   http://192.168.4.1) atau dari server pengembangan lokal.
   ────────────────────────────────────────────────────────────── */

import type { EspSample, EspSerialHandle } from "./espSerial";

export const ESP_HOTSPOT_SSID = "Hemodialisis-PA";
export const ESP_HOTSPOT_IP = "192.168.4.1";
export const ESP_MDNS_HOST = "hemodialisis.local";
const HOST_KEY = "espWifiHost";

/** WiFi diizinkan browser hanya pada halaman non-HTTPS. */
export function isWifiAllowed(): boolean {
  return typeof location !== "undefined" && location.protocol !== "https:";
}

/** GUI sedang dibuka langsung dari web server ESP. */
export function isServedFromEsp(): boolean {
  if (typeof location === "undefined" || location.protocol !== "http:") return false;
  const h = location.hostname;
  return !!h && h !== "localhost" && h !== "127.0.0.1" && h !== "[::1]";
}

export function loadWifiHost(): string {
  if (isServedFromEsp()) return location.host;
  try {
    return localStorage.getItem(HOST_KEY) || ESP_MDNS_HOST;
  } catch {
    return ESP_MDNS_HOST;
  }
}

export function saveWifiHost(host: string): void {
  try {
    localStorage.setItem(HOST_KEY, host);
  } catch {
    /* noop */
  }
}

type WsOptions = {
  host: string;
  onData: (s: EspSample) => void;
  onClose?: (err?: unknown) => void;
  timeoutMs?: number;
};

export function connectEspWs(opts: WsOptions): Promise<EspSerialHandle> {
  const host = opts.host.trim().replace(/^wss?:\/\//, "").replace(/^https?:\/\//, "").replace(/\/.*$/, "");
  return new Promise((resolve, reject) => {
    let ws: WebSocket;
    try {
      ws = new WebSocket(`ws://${host}/ws`);
    } catch (e) {
      reject(e instanceof Error ? e : new Error(String(e)));
      return;
    }
    let opened = false;
    let closedByUser = false;
    const fail = (msg: string) => {
      clearTimeout(timer);
      try {
        ws.close();
      } catch {
        /* noop */
      }
      reject(new Error(msg));
    };
    const timer = setTimeout(
      () =>
        !opened &&
        fail(
          `ESP tidak ditemukan di ${host} lewat WiFi. Pastikan laptop/HP satu jaringan dengan ESP ` +
            `(hotspot "${ESP_HOTSPOT_SSID}" → ${ESP_HOTSPOT_IP}).`,
        ),
      opts.timeoutMs ?? 5000,
    );

    const handle: EspSerialHandle = {
      disconnect: async () => {
        closedByUser = true;
        try {
          ws.close();
        } catch {
          /* noop */
        }
      },
      getInfo: () => ({}),
      send: async (cmd: string) => {
        if (ws.readyState === WebSocket.OPEN) ws.send(cmd);
      },
    };

    ws.onopen = () => {
      opened = true;
      clearTimeout(timer);
      resolve(handle);
    };
    ws.onmessage = (ev) => {
      for (const raw of String(ev.data).split("\n")) {
        const line = raw.trim();
        if (!line || line[0] !== "{") continue; // ACK / baris rekam mentah "D,..." dilewati
        try {
          opts.onData(JSON.parse(line) as EspSample);
        } catch {
          /* baris rusak → lewati */
        }
      }
    };
    ws.onerror = () => {
      if (!opened) fail(`Gagal membuka WebSocket ke ${host}.`);
    };
    ws.onclose = () => {
      if (opened) opts.onClose?.(closedByUser ? undefined : new Error("WiFi terputus"));
    };
  });
}
