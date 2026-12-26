/* ──────────────────────────────────────────────────────────────
   espContext.tsx — Koneksi ESP32 (Web Serial) yang DIBAGI ke seluruh app.

   Ditaruh di atas <App> (lihat main.tsx) supaya:
     - Tab Patient Monitoring & Hemodialysis Monitor sama-sama bisa
       baca data & kirim perintah ke ESP.
     - Koneksi TIDAK putus saat pindah tab (komponen tab boleh unmount,
       provider ini tetap hidup).
     - Cabut/colok USB → auto-reconnect tanpa popup (izin diingat browser).
     - Jalur WiFi (WebSocket, espWs.ts) memakai data & perintah yang sama.
       Bila GUI dibuka dari ESP (http://hemodialisis.local / 192.168.4.1)
       WiFi tersambung otomatis dan disambung ulang bila sempat putus.
   ────────────────────────────────────────────────────────────── */

import { RPM_SENSOR_READY, estimateFlow } from "./espSerial";
import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type MutableRefObject,
  type ReactNode,
} from "react";
import {
  connectEsp,
  isWebSerialSupported,
  listAuthorizedPorts,
  requestNewPort,
  type EspNetInfo,
  type EspPort,
  type EspSample,
  type EspSerialHandle,
} from "./espSerial";
import {
  connectEspWs,
  isServedFromEsp,
  isWifiAllowed,
  loadWifiHost,
  saveWifiHost,
} from "./espWs";

export type EspTransport = "usb" | "wifi";

type BtnHandler = (btn: string) => void;

export type EspContextValue = {
  connected: boolean;
  connecting: boolean;
  error: string | null;
  ports: EspPort[];
  selectedPortIdx: number;
  setSelectedPortIdx: (n: number) => void;
  /** sampel terakhir dari ESP (dibaca via .current di loop render) */
  sampleRef: MutableRefObject<EspSample | null>;
  /** waktu (Date.now) sampel terakhir diterima */
  sampleAtRef: MutableRefObject<number>;
  connectedRef: MutableRefObject<boolean>;
  supported: boolean;
  connect: (chosen?: EspPort) => Promise<void>;
  connectNew: () => Promise<void>; // memunculkan dialog browser (sekali)
  disconnect: () => Promise<void>;
  send: (cmd: string) => void;
  refreshPorts: () => Promise<EspPort[]>;
  /** daftarkan handler untuk event tombol fisik {"btn":...} dari ESP */
  setBtnHandler: (fn: BtnHandler | null) => void;
  /** jalur koneksi aktif (null bila terputus) */
  transport: EspTransport | null;
  /** status WiFi ESP terakhir yang dilaporkan */
  net: EspNetInfo | null;
  wifiAllowed: boolean;
  servedFromEsp: boolean;
  wifiHost: string;
  setWifiHost: (h: string) => void;
  connectWifi: (host?: string) => Promise<void>;
  /** simpan WiFi router di ESP (ssid kosong = lupakan → hotspot ESP) */
  setEspWifi: (ssid: string, pass: string) => void;
  setEspApPass: (pass: string) => void;
};

const Ctx = createContext<EspContextValue | null>(null);

export function useEsp(): EspContextValue {
  const c = useContext(Ctx);
  if (!c) throw new Error("useEsp harus dipakai di dalam <EspProvider>");
  return c;
}

export function EspProvider({ children }: { children: ReactNode }) {
  const [connected, setConnected] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ports, setPorts] = useState<EspPort[]>([]);
  const [selectedPortIdx, setSelectedPortIdx] = useState(0);
  const [transport, setTransport] = useState<EspTransport | null>(null);
  const [net, setNet] = useState<EspNetInfo | null>(null);
  const [wifiHost, setWifiHostState] = useState(loadWifiHost);
  const transportRef = useRef<EspTransport | null>(null);
  const wantWifiRef = useRef(false); // sambung ulang otomatis bila WiFi putus
  const wifiBusyRef = useRef(false); // percobaan WiFi sedang berjalan
  transportRef.current = transport;

  const connectedRef = useRef(false);
  const sampleRef = useRef<EspSample | null>(null);
  const sampleAtRef = useRef(0);
  const handleRef = useRef<EspSerialHandle | null>(null);
  const btnRef = useRef<BtnHandler | null>(null);
  const connectRef = useRef<((p?: EspPort) => Promise<void>) | null>(null);
  const autoTried = useRef(false);
  connectedRef.current = connected;

  async function refreshPorts(): Promise<EspPort[]> {
    const list = await listAuthorizedPorts();
    setPorts(list);
    setSelectedPortIdx((i) => (i >= list.length ? 0 : i));
    return list;
  }

  // Sampel dari jalur mana pun (USB/WiFi) diproses sama.
  function handleSample(s: EspSample) {
    if (!s) return;
    if (typeof s.btn === "string") {
      btnRef.current?.(s.btn);
      return;
    }
    if (s.net) {
      setNet(s.net);
      return;
    }
    if (!RPM_SENSOR_READY) {
      // sensor RPM belum siap → laju alir diperkirakan dari tekanan arteri (hasil uji laju alir)
      delete s.rpm;
      const q = estimateFlow(s.art, s.pwm);
      if (q === undefined) delete s.flow; else s.flow = q;
    }
    sampleRef.current = s;
    sampleAtRef.current = Date.now();
  }

  function markClosed(t: EspTransport) {
    if (transportRef.current !== t) return; // event dari jalur lain → abaikan
    handleRef.current = null;
    sampleRef.current = null;
    transportRef.current = null;
    setTransport(null);
    setConnected(false);
  }

  function setWifiHost(h: string) {
    setWifiHostState(h);
    saveWifiHost(h);
  }

  async function connectWifi(host?: string): Promise<void> {
    const target = (host ?? wifiHost).trim();
    if (!target) return;
    if (!isWifiAllowed()) {
      setError(
        "Halaman HTTPS (GitHub Pages) tidak bisa tersambung ke ESP lewat WiFi. " +
          "Sambungkan laptop/HP ke WiFi ESP lalu buka http://hemodialisis.local atau http://192.168.4.1.",
      );
      return;
    }
    if (wifiBusyRef.current) return;
    if (handleRef.current) await disconnect();
    wifiBusyRef.current = true;
    setError(null);
    setConnecting(true);
    wantWifiRef.current = true;
    try {
      const handle = await connectEspWs({
        host: target,
        onData: handleSample,
        onClose: () => markClosed("wifi"),
      });
      handleRef.current = handle;
      transportRef.current = "wifi";
      setTransport("wifi");
      setConnected(true);
      if (target !== wifiHost && !isServedFromEsp()) setWifiHost(target);
      void handle.send("N");
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      // Saat menyambung ulang otomatis jangan banjiri layar dengan error.
      if (!connectedRef.current) setError(msg);
    } finally {
      wifiBusyRef.current = false;
      setConnecting(false);
    }
  }
  const connectWifiRef = useRef(connectWifi);
  connectWifiRef.current = connectWifi;

  async function connect(chosen?: EspPort): Promise<void> {
    if (!isWebSerialSupported()) {
      setError(
        "Browser ini tidak mendukung Web Serial. Gunakan Google Chrome atau Microsoft Edge versi desktop.",
      );
      return;
    }
    const picked = chosen ?? ports[selectedPortIdx];
    setError(null);
    setConnecting(true);
    try {
      if (handleRef.current) await disconnect();
      const handle = await connectEsp({
        baudRate: 115200,
        port: picked?.port,
        onData: handleSample,
        onClose: () => markClosed("usb"),
      });
      handleRef.current = handle;
      transportRef.current = "usb";
      setTransport("usb");
      setConnected(true);
      void handle.send("N"); // minta status WiFi ESP
      void refreshPorts();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      if (!/no port selected|cancel|abort|chosen/i.test(msg)) setError(msg);
    } finally {
      setConnecting(false);
    }
  }
  connectRef.current = connect;

  async function connectNew(): Promise<void> {
    if (!isWebSerialSupported()) {
      setError(
        "Browser ini tidak mendukung Web Serial. Gunakan Google Chrome atau Microsoft Edge versi desktop.",
      );
      return;
    }
    try {
      const port = await requestNewPort(); // ← dialog browser (sekali per device)
      const list = await refreshPorts();
      const idx = list.findIndex((p) => p.port === port);
      if (idx >= 0) setSelectedPortIdx(idx);
      await connect(list[idx] ?? { port, label: "Port baru" });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      if (!/no port selected|cancel|abort|chosen/i.test(msg)) setError(msg);
    }
  }

  async function disconnect(): Promise<void> {
    const h = handleRef.current;
    handleRef.current = null;
    sampleRef.current = null;
    wantWifiRef.current = false; // diputus manual → jangan sambung ulang
    transportRef.current = null;
    setTransport(null);
    setConnected(false);
    if (h) {
      try {
        await h.disconnect();
      } catch {
        /* noop */
      }
    }
  }

  function send(cmd: string): void {
    void handleRef.current?.send(cmd);
  }

  function setBtnHandler(fn: BtnHandler | null): void {
    btnRef.current = fn;
  }

  function setEspWifi(ssid: string, pass: string): void {
    send(ssid ? `W${ssid}\t${pass}\n` : "W\n");
  }

  function setEspApPass(pass: string): void {
    send(`A${pass}\n`);
  }

  // GUI dibuka dari ESP → sambung WiFi otomatis; jaga tetap tersambung.
  useEffect(() => {
    if (isServedFromEsp()) {
      wantWifiRef.current = true;
      void connectWifiRef.current(location.host);
    }
    const id = setInterval(() => {
      if (wantWifiRef.current && !connectedRef.current && !handleRef.current) {
        void connectWifiRef.current();
      }
    }, 3000);
    return () => clearInterval(id);
  }, []);

  // Auto-connect saat app dibuka (tanpa popup bila port sudah diizinkan).
  useEffect(() => {
    if (autoTried.current) return;
    autoTried.current = true;
    (async () => {
      if (isServedFromEsp()) return; // dibuka dari ESP → pakai WiFi
      const list = await refreshPorts();
      if (list.length > 0 && !connectedRef.current) {
        await connect(list[0]);
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Cabut/colok USB → auto reconnect tanpa popup.
  useEffect(() => {
    if (!isWebSerialSupported()) return;
    const serial = (navigator as unknown as {
      serial: {
        addEventListener: (t: string, cb: () => void) => void;
        removeEventListener: (t: string, cb: () => void) => void;
      };
    }).serial;

    const onConnect = async () => {
      if (connectedRef.current) return;
      const list = await listAuthorizedPorts();
      setPorts(list);
      if (list.length > 0) await connectRef.current?.(list[0]);
    };
    const onDisconnect = async () => {
      markClosed("usb"); // hanya memutus bila yang aktif memang USB
      setPorts(await listAuthorizedPorts());
    };

    serial.addEventListener("connect", onConnect);
    serial.addEventListener("disconnect", onDisconnect);
    return () => {
      serial.removeEventListener("connect", onConnect);
      serial.removeEventListener("disconnect", onDisconnect);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const value: EspContextValue = {
    connected,
    connecting,
    error,
    ports,
    selectedPortIdx,
    setSelectedPortIdx,
    sampleRef,
    sampleAtRef,
    connectedRef,
    supported: isWebSerialSupported(),
    connect,
    connectNew,
    disconnect,
    send,
    refreshPorts,
    setBtnHandler,
    transport,
    net,
    wifiAllowed: isWifiAllowed(),
    servedFromEsp: isServedFromEsp(),
    wifiHost,
    setWifiHost,
    connectWifi,
    setEspWifi,
    setEspApPass,
  };

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
