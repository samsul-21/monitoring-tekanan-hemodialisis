/* ──────────────────────────────────────────────────────────────
   espContext.tsx — Koneksi ESP32 (Web Serial) yang DIBAGI ke seluruh app.

   Ditaruh di atas <App> (lihat main.tsx) supaya:
     - Tab Patient Monitoring & Hemodialysis Monitor sama-sama bisa
       baca data & kirim perintah ke ESP.
     - Koneksi TIDAK putus saat pindah tab (komponen tab boleh unmount,
       provider ini tetap hidup).
     - Cabut/colok USB → auto-reconnect tanpa popup (izin diingat browser).
   ────────────────────────────────────────────────────────────── */

import { RPM_SENSOR_READY } from "./espSerial";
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
  type EspPort,
  type EspSample,
  type EspSerialHandle,
} from "./espSerial";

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
      const handle = await connectEsp({
        baudRate: 115200,
        port: picked?.port,
        onData: (s) => {
          if (s && typeof s.btn === "string") {
            btnRef.current?.(s.btn);
            return;
          }
          if (!RPM_SENSOR_READY && s) { delete s.rpm; delete s.flow; } // sensor belum siap
          sampleRef.current = s;
          sampleAtRef.current = Date.now();
        },
        onClose: () => {
          handleRef.current = null;
          sampleRef.current = null;
          setConnected(false);
        },
      });
      handleRef.current = handle;
      setConnected(true);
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

  // Auto-connect saat app dibuka (tanpa popup bila port sudah diizinkan).
  useEffect(() => {
    if (autoTried.current) return;
    autoTried.current = true;
    (async () => {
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
      handleRef.current = null;
      sampleRef.current = null;
      setConnected(false);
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
  };

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
