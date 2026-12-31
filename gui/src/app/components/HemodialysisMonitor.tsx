import { RPM_SENSOR_READY } from "../lib/espSerial";
import { useEffect, useRef, useState } from "react";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "./ui/card";
import { Button } from "./ui/button";
import { Badge } from "./ui/badge";
import { Input } from "./ui/input";
import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  ReferenceLine,
  ResponsiveContainer,
} from "recharts";
import {
  HeartPulse,
  Activity,
  Waves,
  Gauge,
  AlertTriangle,
  Play,
  Lock,
  RotateCcw,
  Download,
  CheckCircle,
  Clock,
  SlidersHorizontal,
  Cpu,
  Usb,
  Unplug,
  Droplets,
} from "lucide-react";
import {
  connectEsp,
  isWebSerialSupported,
  listAuthorizedPorts,
  requestNewPort,
  type EspPort,
  type EspSample,
  type EspSerialHandle,
} from "../lib/espSerial";
import { useEsp } from "../lib/espContext";
import { useSession } from "../lib/sessionContext";
import { startAlarm, stopAlarm } from "../lib/alarmSound";
import { steadyInterval } from "../lib/steadyInterval";

/* ──────────────────────────────────────────────────────────────
   Monitor Hemodinamik Hemodialisis — bergaya Medical Monitoring
   Dashboard. Arteri = biru, Vena = hijau-teal.
   Pipeline sinyal: Median (window 5) → EWMA (alpha 0.1).
   ────────────────────────────────────────────────────────────── */

const N = 100; // panjang buffer gelombang
const SWEEP_GAP = 4; // titik kosong di depan kursor (gaya osiloskop)
const MEDIAN_WIN = 5;
const ALPHA = 0.1;
const SIGNAL_INTERVAL = 80; // ms
const ML_PER_REV = 3.9; // kalibrasi pompa peristaltik (mL / putaran)
const PUMP_RPM = 72;
const HEARTBEAT_MS = 1000; // sinyal hidup ke ESP; firmware menghentikan pompa bila hilang 3 dtk
const DATA_TIMEOUT_MS = 2000; // sesi dihentikan bila data sensor berhenti selama ini
const SAMPLE_RATE = "10 Hz"; // laju kirim data firmware (1 paket / 100 ms)
const ADC_RES = "24-bit";

type Params = {
  artNormMin: number;
  artNormMax: number;
  venNormMin: number;
  venNormMax: number;
  artAlarm: number;
  venAlarm: number;
};

const DEFAULT_PARAMS: Params = {
  artNormMin: -150,
  artNormMax: -50,
  venNormMin: 80,
  venNormMax: 180,
  artAlarm: -200,
  venAlarm: 250,
};

type Sample = {
  art: number;
  artMed: number;
  artRaw: number;
  ven: number;
  venMed: number;
  venRaw: number;
  rpm: number | null; // null = tidak diukur
  flow: number | null;
  block: boolean;
  pwm?: number | null; // PWM pompa dari firmware
  pumpMode?: string; // "Manual" | "PID"
  sp?: number | null; // setpoint aktif di firmware (mmHg)
};

type LogType = "ok" | "warn" | "err" | "info" | "emg";
type LogLine = { type: LogType; ts: string; msg: string };

type BannerType = "idle" | "ok" | "emg" | "done";


/* ── Kendali PID pompa (dijalankan firmware; umpan balik tekanan ARTERI) ── */
type PidParams = { sp: number; kp: number; ki: number; kd: number; min: number; max: number };
// Kp 1,5, Ki 3: uji alat 31 Des 2026 (4 ulangan, Kd 0 terbaik); min 160: motor tetap berputar ≥ ~160 (mode PID mulai dari PWM perkiraan setpoint, minimal 190, tanpa kick-start)
const DEFAULT_PID: PidParams = { sp: -80, kp: 1.5, ki: 3, kd: 0, min: 160, max: 255 };
const PID_KEY = "hdPidParams_v2"; // v2 (31 Des 2026): setelan lama Kp2/Ki1 yang tersimpan di browser diabaikan
function loadPid(): PidParams {
  try {
    const j = JSON.parse(localStorage.getItem(PID_KEY) || "null");
    if (j && typeof j.sp === "number") return { ...DEFAULT_PID, ...j };
  } catch {
    /* noop */
  }
  return DEFAULT_PID;
}
const pidCommand = (p: PidParams) => `C${p.sp},${p.kp},${p.ki},${p.kd},${p.min},${p.max};`;
const pidSummary = (p: PidParams) =>
  `PID setpoint ${p.sp} mmHg, Kp ${p.kp}, Ki ${p.ki}, Kd ${p.kd}, PWM ${p.min}-${p.max}`;
function pidError(p: PidParams, artAlarm: number): string | null {
  if ([p.sp, p.kp, p.ki, p.kd, p.min, p.max].some((v) => !Number.isFinite(v))) return "Parameter PID harus berupa angka.";
  if (p.sp >= 0) return "Setpoint arteri harus negatif (mmHg).";
  if (p.sp <= artAlarm + 10) return `Setpoint harus di atas batas alarm arteri (${artAlarm}) minimal 10 mmHg.`;
  if (p.kp < 0 || p.ki < 0 || p.kd < 0) return "Kp, Ki, dan Kd tidak boleh negatif.";
  if (p.min < 0 || p.max > 255 || p.min >= p.max) return "Batas PWM harus 0 ≤ min < max ≤ 255.";
  return null;
}

const rpmToFlow = (rpm: number) => rpm * ML_PER_REV;
// Tekanan dari ESP dikirim 2 desimal (0,01 mmHg); disimpan 2 desimal, ditampilkan 1 desimal.
const r2 = (v: number) => Math.round(v * 100) / 100;
const fmtP = (v: number) => (Number.isInteger(v) ? String(v) : v.toFixed(1));
const fmtSigned = (v: number) => (v > 0 ? "+" : "") + fmtP(v);

function medFilter(win: number[], val: number, sz: number) {
  win.push(val);
  if (win.length > sz) win.shift();
  return [...win].sort((a, b) => a - b)[Math.floor(win.length / 2)];
}

function nowTime() {
  return new Date().toTimeString().slice(0, 8);
}

export function HemodialysisMonitor() {
  /* ── Biodata & hasil sesi dibagi ke tab Patient Monitoring (sessionContext) ── */
  const session = useSession();
  const {
    patientName,
    setPatientName,
    patientAge,
    setPatientAge,
    resultsRef: sessionData,
    metaRef: sessionMeta,
    bumpData,
  } = session;

  /* ── Konfigurasi (dapat diubah sebelum Start) ── */
  const [durationMin, setDurationMin] = useState(5);
  const [params, setParams] = useState<Params>(DEFAULT_PARAMS);

  /* ── Status sesi ── */
  const [running, setRunning] = useState(false);
  const [emergency, setEmergency] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [purging, setPurging] = useState(false); // Mode Purge (kosongkan selang, di luar sesi)
  const [purgeSpeed, setPurgeSpeed] = useState(100); // % kecepatan pompa saat purge (→ PWM)
  const [purgePulse, setPurgePulse] = useState(true); // hentak ON/OFF (lebih bersih)
  const [purgeDuration, setPurgeDuration] = useState(30); // detik, auto-stop purge
  const [pwmTest, setPwmTest] = useState(false); // Mode Uji PWM: purge + tekanan live ditampilkan
  const [pumpMode, setPumpMode] = useState<"manual" | "pid">("pid"); // bawaan PID; manual hanya lewat Mode teknisi
  const [pid, setPidState] = useState<PidParams>(loadPid);
  const pidRef = useRef(pid);
  pidRef.current = pid;
  const [manualPwm, setManualPwmState] = useState<number>(() => {
    const v = Number(localStorage.getItem("hdManualPwm"));
    return Number.isFinite(v) && v >= 0 && v <= 255 && localStorage.getItem("hdManualPwm") !== null ? v : 255;
  });
  const setManualPwm = (v: number) => {
    setManualPwmState(v);
    try {
      localStorage.setItem("hdManualPwm", String(v));
    } catch {
      /* noop */
    }
  };
  const setPid = (p: PidParams) => {
    setPidState(p);
    try {
      localStorage.setItem(PID_KEY, JSON.stringify(p));
    } catch {
      /* noop */
    }
  };

  /* ── Data tampilan ── */
  const [artData, setArtData] = useState(
    Array.from({ length: N }, (_, i) => ({ i, v: null as number | null, raw: null as number | null })),
  );
  const [venData, setVenData] = useState(
    Array.from({ length: N }, (_, i) => ({ i, v: null as number | null, raw: null as number | null })),
  );
  const [espLive, setEspLive] = useState(false);
  const [metrics, setMetrics] = useState<Sample | null>(null);
  const [banner, setBanner] = useState<{ type: BannerType; msg: string }>({
    type: "idle",
    msg: "Siap — isi data pasien & durasi, lalu tekan Start.",
  });
  const [logLines, setLogLines] = useState<LogLine[]>([
    { type: "info", ts: nowTime(), msg: "Sistem siap. Atur durasi lalu tekan Start." },
  ]);
  const [dataCount, setDataCount] = useState(0);
  const [showToast, setShowToast] = useState(false);
  const [blockageText, setBlockageText] = useState("Pump tidak aktif");
  const [blockageState, setBlockageState] = useState<"off" | "on" | "emg">("off");
  const [clock, setClock] = useState(nowTime());

  /* ── Koneksi ESP32 (USB Serial) — dibagi via EspProvider (lihat espContext) ── */
  const {
    connected: espConnected,
    connecting: espConnecting,
    error: espError,
    ports: espPorts,
    selectedPortIdx,
    setSelectedPortIdx,
    sampleRef: espSampleRef,
    sampleAtRef: espSampleAtRef,
    connectedRef: espConnectedRef,
    connect: handleConnectEsp,
    connectNew: handlePickNewPort,
    disconnect: handleDisconnectEsp,
    send: espSend,
    setBtnHandler,
  } = useEsp();

  /* ── State internal simulasi (ref agar bebas stale-closure) ── */
  const emaArt = useRef(-100);
  const emaVen = useRef(130);
  const sigT = useRef(0);
  const artRawWin = useRef<number[]>([]);
  const venRawWin = useRef<number[]>([]);
  const artBuf = useRef<(number | null)[]>(Array(N).fill(null));
  const venBuf = useRef<(number | null)[]>(Array(N).fill(null));
  const artRawBuf = useRef<(number | null)[]>(Array(N).fill(null));
  const venRawBuf = useRef<(number | null)[]>(Array(N).fill(null));
  // Grafik gaya osiloskop: "sinar" menulis titik baru di posisi kursor yang bergerak
  // dari kiri ke kanan; sampai ujung kanan kembali ke kiri dan menimpa jejak lama.
  // SWEEP_GAP titik di depan kursor dikosongkan sebagai pemisah jejak baru/lama.
  const sweepIdx = useRef(0);
  const pushGrafik = (a: number | null, v: number | null, ar: number | null, vr: number | null) => {
    const k = sweepIdx.current;
    const tulis = (buf: { current: (number | null)[] }, val: number | null) => {
      const nb = [...buf.current];
      nb[k] = val;
      for (let g = 1; g <= SWEEP_GAP; g++) nb[(k + g) % N] = null;
      buf.current = nb;
    };
    tulis(artBuf, a);
    tulis(venBuf, v);
    tulis(artRawBuf, ar);
    tulis(venRawBuf, vr);
    sweepIdx.current = (k + 1) % N;
    setArtData(artBuf.current.map((x, i) => ({ i, v: x, raw: artRawBuf.current[i] })));
    setVenData(venBuf.current.map((x, i) => ({ i, v: x, raw: venRawBuf.current[i] })));
  };
  const espLiveRef = useRef(false);
  const hwSession = useRef(false);        // sesi berjalan memakai ESP (bukan simulasi)
  const hwStartedAt = useRef(0);          // awal sesi/purge, untuk tenggang data pertama
  const lastHeartbeat = useRef(0);
  const limitWarned = useRef(false);
  const purgeEndAt = useRef(0);           // batas waktu purge (ikut diperiksa loop pemantauan)
  const silenceOnConnect = useRef(false); // Reset ditekan saat USB lepas
  const blockageActive = useRef(false);
  const alarmActive = useRef(false);
  const blockageCountdown = useRef(999);
  const lastLogTime = useRef(0);
  const lastSample = useRef<Sample | null>(null);
  const purgeTimer = useRef<number | null>(null);  // auto-stop purge
  const pulseTimer = useRef<number | null>(null);  // siklus hentak pulse
  const pulseOnPhase = useRef(true);               // true: tick berikutnya nyalakan motor
  const purgeSpeedRef = useRef(purgeSpeed);        // mirror agar pulseTick baca nilai terbaru
  // sessionData (hasil) kini dari sessionContext (dialias di atas).
  const sessionStart = useRef<string>("-");

  /* ── Mirror state terbaru untuk interval ── */
  const runningRef = useRef(running);
  const purgingRef = useRef(purging);
  const emergencyRef = useRef(emergency);
  const elapsedRef = useRef(elapsed);
  const paramsRef = useRef(params);
  const durationRef = useRef(durationMin * 60);
  runningRef.current = running;
  purgingRef.current = purging;
  emergencyRef.current = emergency;
  elapsedRef.current = elapsed;
  paramsRef.current = params;
  durationRef.current = durationMin * 60;
  purgeSpeedRef.current = purgeSpeed;
  const pwmTestRef = useRef(pwmTest);
  pwmTestRef.current = pwmTest;

  const locked = running && !emergency;

  /* ── Sumbu-Y gelombang (dari threshold) ── */
  const artYMin = params.artAlarm - 10;
  const artYMax = Math.max(0, params.artNormMax + 20);
  const venYMin = Math.min(0, params.venNormMin - 20);
  const venYMax = params.venAlarm + 10;

  function addLog(type: LogType, msg: string) {
    setLogLines((prev) => [...prev, { type, ts: nowTime(), msg }].slice(-4));
  }

  // Sumbatan acak HANYA untuk demo simulasi. Sesi yang dimulai dengan ESP
  // tersambung memakai deteksi nyata (flag "block" & ambang tekanan).
  function scheduleBlockage() {
    if (hwSession.current) {
      blockageCountdown.current = Infinity;
      return;
    }
    const d = durationRef.current;
    blockageCountdown.current =
      Math.floor(Math.random() * Math.max(10, d * 0.6)) + 15;
  }

  /* ── Kontrol durasi manual ── */
  function onDurationChange(val: string) {
    if (locked) return;
    let mins = parseInt(val, 10);
    if (isNaN(mins) || mins < 1) mins = 1;
    if (mins > 60) mins = 60;
    setDurationMin(mins);
  }

  /* ── Edit threshold ── */
  function updateParam(key: keyof Params, val: string) {
    if (locked) return;
    const n = parseInt(val, 10);
    if (isNaN(n)) return;
    setParams((p) => {
      const next = { ...p, [key]: n };
      // jaga min <= max
      if (next.artNormMin > next.artNormMax && (key === "artNormMin" || key === "artNormMax")) {
        const a = Math.min(next.artNormMin, next.artNormMax);
        const b = Math.max(next.artNormMin, next.artNormMax);
        next.artNormMin = a;
        next.artNormMax = b;
      }
      if (next.venNormMin > next.venNormMax && (key === "venNormMin" || key === "venNormMax")) {
        const a = Math.min(next.venNormMin, next.venNormMax);
        const b = Math.max(next.venNormMin, next.venNormMax);
        next.venNormMin = a;
        next.venNormMax = b;
      }
      return next;
    });
  }

  // Saat idle, EMA mengikuti titik tengah pita normal
  useEffect(() => {
    if (!running && !emergency) {
      emaArt.current = (params.artNormMin + params.artNormMax) / 2;
      emaVen.current = (params.venNormMin + params.venNormMax) / 2;
    }
  }, [params, running, emergency]);

  function clearBuffers() {
    artBuf.current = Array(N).fill(null);
    venBuf.current = Array(N).fill(null);
    artRawBuf.current = Array(N).fill(null);
    venRawBuf.current = Array(N).fill(null);
    sweepIdx.current = 0;
    setArtData(Array.from({ length: N }, (_, i) => ({ i, v: null, raw: null })));
    setVenData(Array.from({ length: N }, (_, i) => ({ i, v: null, raw: null })));
  }

  /* espSend, koneksi, port & auto-reconnect kini dikelola EspProvider (espContext). */

  /* ── Mode Purge (kosongkan selang, DI LUAR sesi HD) ──
     Menjalankan pompa (relay+motor) tanpa merekam data / memicu alarm.
     Durasi (auto-stop) bisa diatur. Opsi PULSE: motor di-hentak ON/OFF
     dengan menukar 'V<pwm>' ↔ 'V0' (relay tetap tersambung, tanpa beep/klik)
     → slug udara menyapu sisa tetesan lebih bersih daripada aliran rata.   */
  const PULSE_ON_MS = 800;   // durasi fase ON tiap hentakan
  const PULSE_OFF_MS = 400;  // durasi fase OFF tiap hentakan
  function clearPurgeTimers() {
    if (purgeTimer.current) { window.clearTimeout(purgeTimer.current); purgeTimer.current = null; }
    if (pulseTimer.current) { window.clearTimeout(pulseTimer.current); pulseTimer.current = null; }
  }
  function pulseTick() {
    if (pulseOnPhase.current) {                       // → nyalakan motor
      const pwm = Math.round((purgeSpeedRef.current / 100) * 255);
      espSend("V" + pwm);
      pulseOnPhase.current = false;
      pulseTimer.current = window.setTimeout(pulseTick, PULSE_ON_MS);
    } else {                                           // → matikan motor (relay tetap ON)
      espSend("V0");
      pulseOnPhase.current = true;
      pulseTimer.current = window.setTimeout(pulseTick, PULSE_OFF_MS);
    }
  }
  function startPurge() {
    if (running || emergency) return;
    const pwm = Math.max(0, Math.min(255, Math.round((purgeSpeed / 100) * 255)));
    espSend("1");          // pastikan stream nyala
    espSend("b");          // pastikan buzzer mati
    espSend("V" + pwm);    // set kecepatan pompa untuk purge (fase ON pertama)
    hwStartedAt.current = Date.now();
    lastHeartbeat.current = Date.now();
    purgeEndAt.current = Date.now() + purgeDuration * 1000;
    espSend("H");          // aktifkan pengaman putus-koneksi di firmware
    espSend("K");          // pompa ON (relay → motor)
    setPurging(true);
    setBlockageState("on");
    setBlockageText(pwmTest ? `Mode Uji PWM ${pwm}` : purgePulse ? "Mode Purge (pulse)" : "Mode Purge");
    setBanner({
      type: "ok",
      msg: `Mode Purge ${purgeSpeed}%${purgePulse ? " · pulse" : ""} — mengosongkan selang. Auto-stop ${purgeDuration} dtk.`,
    });
    addLog("info", pwmTest
      ? `Mode Uji PWM dimulai @ PWM ${pwm} — tekanan live ditampilkan.`
      : `Mode Purge dimulai @ ${purgeSpeed}%${purgePulse ? " (pulse)" : ""}.`);
    clearPurgeTimers();
    if (purgePulse && !pwmTest) {
      pulseOnPhase.current = false;                    // sudah ON; tick berikutnya → OFF
      pulseTimer.current = window.setTimeout(pulseTick, PULSE_ON_MS);
    }
    purgeTimer.current = window.setTimeout(() => stopPurge(true), purgeDuration * 1000);
  }
  function stopPurge(auto = false) {
    clearPurgeTimers();
    espSend("k"); // pompa OFF (motor → relay)
    setPurging(false);
    setBlockageState("off");
    setBlockageText("Pump tidak aktif");
    setBanner({
      type: "idle",
      msg: auto ? "Purge selesai (auto-stop). Atur durasi lalu tekan Start." : "Purge dihentikan. Atur durasi lalu tekan Start.",
    });
    addLog("info", auto ? "Mode Purge auto-stop (pengaman)." : "Mode Purge dihentikan operator.");
  }

  /* ── Start ── */
  function startSession() {
    const usePid = pumpMode === "pid" && espConnectedRef.current;
    if (usePid) {
      const err = pidError(pid, params.artAlarm);
      if (err) {
        addLog("warn", `PID belum valid: ${err}`);
        return;
      }
    }
    // Bila sempat purge, hentikan dulu (bersihkan timer pengaman).
    if (purging || purgeTimer.current) stopPurge();
    // Hardware: mulai stream, kembalikan pompa ke kecepatan penuh, nyalakan
    // relay/pompa, pastikan buzzer mati. (V255 agar sesi tak terpengaruh speed purge.)
    hwSession.current = espConnectedRef.current;
    hwStartedAt.current = Date.now();
    lastHeartbeat.current = Date.now();
    limitWarned.current = false;
    espSend("T" + params.venAlarm + ";"); // batas sumbatan firmware = Alarm Ven
    espSend("1");
    if (usePid) {
      espSend(pidCommand(pid)); // PID aktif; firmware memulai pompa dari PWM perkiraan setpoint
      addLog("info", `Kendali ${pidSummary(pid)}.`);
    } else {
      espSend("V" + manualPwm); // manual (juga mematikan PID di firmware)
      if (espConnectedRef.current) addLog("info", `Kendali manual PWM ${manualPwm}.`);
    }
    espSend("H"); // aktifkan pengaman putus-koneksi di firmware
    espSend("K");
    espSend("b");
    stopAlarm();

    sigT.current = 0;
    emaArt.current = 0;
    emaVen.current = 0;
    artRawWin.current = [];
    venRawWin.current = [];
    clearBuffers();
    sessionData.current = [];
    lastSample.current = null;
    sessionStart.current = new Date().toLocaleString("id-ID");
    // simpan meta sesi ke context (dipakai saat ekspor CSV/PDF di tab Patient)
    sessionMeta.current = {
      sessionStart: sessionStart.current,
      durationMin,
      artNormMin: params.artNormMin,
      artNormMax: params.artNormMax,
      venNormMin: params.venNormMin,
      venNormMax: params.venNormMax,
      artAlarm: params.artAlarm,
      venAlarm: params.venAlarm,
      mlPerRev: ML_PER_REV,
      pumpCtl: usePid ? pidSummary(pid) : `Manual PWM ${manualPwm}`,
    };
    alarmActive.current = false;
    blockageActive.current = false;
    setDataCount(0);
    bumpData();
    setMetrics(null);
    setElapsed(0);
    setBlockageState("on");
    setBlockageText("Pipa normal");
    scheduleBlockage();
    setRunning(true);
    setEmergency(false);

    const who = [patientName.trim(), patientAge.trim() ? patientAge.trim() + " th" : ""]
      .filter(Boolean)
      .join(", ");
    addLog("ok", hwSession.current
      ? `Blood pump dijalankan.${RPM_SENSOR_READY ? "" : " RPM tidak diukur."}`
      : `Blood pump dijalankan @ ${PUMP_RPM} RPM (${rpmToFlow(PUMP_RPM).toFixed(1)} mL/min)`);
    addLog("info", `Sesi ${durationMin} menit dimulai${who ? " — " + who : ""}.`);
    setBanner({ type: "ok", msg: "Sistem aktif — pengambilan data berjalan. Stop hanya via EMG." });
  }

  /* ── Emergency ── */
  function triggerEmergency(reason: "manual" | "blockage" | "threshold" | "disconnect") {
    if (emergencyRef.current) return;
    // Bila sedang purge, batalkan semua timer & keluar dari mode purge.
    clearPurgeTimers();
    setPurging(false);
    // Hardware: matikan relay/pompa, bunyikan buzzer + alarm suara browser.
    espSend("k");
    espSend("B");
    startAlarm();
    setRunning(false);
    setEmergency(true);
    alarmActive.current = true;
    blockageActive.current = reason === "blockage";
    const msgs = {
      manual: "EMERGENCY — stop paksa operator! Periksa kondisi pasien.",
      blockage: "EMERGENCY — PIPA TERSUMBAT terdeteksi otomatis! Pompa dihentikan.",
      threshold: "EMERGENCY — tekanan di luar batas alarm! Pompa dihentikan otomatis.",
      disconnect: "KONEKSI TERPUTUS — sesi dihentikan, data yang sudah terekam tetap tersimpan. Pastikan pompa berhenti, lalu periksa kabel USB.",
    };
    const logs = {
      manual: "Emergency stop manual oleh operator.",
      blockage: "Sumbatan pipa terdeteksi → Emergency otomatis.",
      threshold: "Threshold alarm terlampaui → Emergency otomatis.",
      disconnect: "Data ESP32 berhenti/terputus → sesi dihentikan.",
    };
    setBanner({ type: "emg", msg: msgs[reason] });
    addLog("emg", logs[reason]);
    setBlockageState("emg");
    setBlockageText(
      reason === "blockage" ? "TERSUMBAT — EMG" : reason === "disconnect" ? "Tidak diketahui — koneksi putus" : "EMERGENCY",
    );
  }

  /* ── Reset setelah emergency ── */
  function resetSession() {
    // Hardware: hentikan alarm & buzzer, pastikan relay/pompa mati (idle).
    stopAlarm();
    if (!espConnectedRef.current) silenceOnConnect.current = true;
    espSend("b");
    espSend("k");
    setRunning(false);
    setEmergency(false);
    alarmActive.current = false;
    blockageActive.current = false;
    setElapsed(0);
    emaArt.current = (paramsRef.current.artNormMin + paramsRef.current.artNormMax) / 2;
    emaVen.current = (paramsRef.current.venNormMin + paramsRef.current.venNormMax) / 2;
    artRawWin.current = [];
    venRawWin.current = [];
    clearBuffers();
    setMetrics(null);
    setBlockageState("off");
    setBlockageText("Pump tidak aktif");
    setBanner({ type: "idle", msg: "Sistem direset — atur durasi, lalu tekan Start." });
    addLog("info", "Emergency diatasi. State direset.");
    scheduleBlockage();
  }

  /* ── Akhir sesi normal ── */
  function endSession() {
    // Hardware: matikan relay/pompa & buzzer, stop alarm suara.
    stopAlarm();
    espSend("b");
    espSend("k");
    setRunning(false);
    setBanner({ type: "done", msg: "Sesi selesai — data berhasil direkam. Tekan Start untuk sesi baru." });
    addLog("info", "Sesi selesai. Data berhasil direkam.");
    setShowToast(true);
    bumpData(); // beri tahu tab Patient Monitoring: hasil siap diekspor
    setTimeout(() => setShowToast(false), 6000);
    setTimeout(() => setElapsed(0), 3000);
  }

  /* ── Event tombol FISIK dari ESP (sinkronkan UI dengan hardware) ──
     ESP mengirim {"btn":"start"|"stop"|"emergency"|"reset"}.               */
  function handleEspButton(btn: string) {
    switch (btn) {
      case "start":
        // Sesi simulasi yang masih jalan diganti sesi nyata (pompa sudah menyala).
        if ((!runningRef.current || !hwSession.current) && !emergencyRef.current) {
          addLog("ok", "Tombol fisik: START ditekan.");
          startSession();
        }
        break;
      case "stop":
        if (runningRef.current) {
          addLog("info", "Tombol fisik: STOP ditekan.");
          endSession();
        }
        break;
      case "emergency":
        addLog("emg", "Tombol fisik: EMERGENCY ditekan.");
        triggerEmergency("manual");
        break;
      case "reset":
        if (emergencyRef.current) {
          addLog("info", "Tombol fisik: RESET ditekan.");
          resetSession();
        }
        break;
      case "watchdog": // firmware menghentikan pompa karena sinyal GUI hilang
        if (runningRef.current || purgingRef.current) triggerEmergency("disconnect");
        break;
      default:
        break;
    }
  }

  // Daftarkan handler tombol fisik ESP (event {"btn":...}) ke context.
  useEffect(() => {
    setBtnHandler(handleEspButton);
    return () => setBtnHandler(null);
  });

  // Catat log saat ESP tersambung.
  useEffect(() => {
    if (espConnected) {
      addLog("ok", "ESP32 tersambung. Data sensor masuk.");
      if (emergencyRef.current) {
        espSend("k"); // masih darurat → pompa tetap mati
        espSend("B");
      } else if (silenceOnConnect.current) {
        espSend("k");
        espSend("b"); // Reset ditekan saat USB lepas → matikan buzzer sekarang
      }
      silenceOnConnect.current = false;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [espConnected]);

  function sampleStatus(s: Sample) {
    const P = paramsRef.current;
    if (s.block) return "Tersumbat";
    if (s.art < P.artAlarm || s.ven > P.venAlarm) return "ALARM";
    if (s.art < P.artNormMin || s.art > P.artNormMax || s.ven < P.venNormMin || s.ven > P.venNormMax)
      return "Peringatan";
    return "Normal";
  }

  /* ── Loop sinyal (80 ms) ── */
  useEffect(() => {
    return steadyInterval(() => {
      // Data ESP nyata diutamakan. Simulasi hanya untuk sesi yang DIMULAI tanpa
      // ESP; sesi nyata tidak pernah beralih ke simulasi, dan sebaliknya.
      const simSession = runningRef.current && !hwSession.current;
      const esp = espConnectedRef.current && !simSession ? espSampleRef.current : null;
      const live = !!esp;
      if (live !== espLiveRef.current) { espLiveRef.current = live; setEspLive(live); }
      const usesPump = (runningRef.current && hwSession.current) || purgingRef.current;
      if (usesPump && !emergencyRef.current) {
        const now = Date.now();
        const lastData = Math.max(espSampleAtRef.current, hwStartedAt.current);
        if (!espConnectedRef.current || now - lastData > DATA_TIMEOUT_MS) {
          alarmActive.current = true;
          triggerEmergency("disconnect");
          return;
        }
        if (purgingRef.current && now >= purgeEndAt.current + 300) {
          stopPurge(true); // cadangan: timer biasa melambat saat jendela di-minimize
          return;
        }
        // Sinyal hidup dikirim dari loop pemantauan ini, jadi bila loop berhenti
        // karena sebab apa pun, firmware ikut menghentikan pompa.
        if (now - lastHeartbeat.current >= HEARTBEAT_MS) {
          lastHeartbeat.current = now;
          espSend("H");
          if (runningRef.current && esp) {
            if (esp.limVen === undefined) {
              if (!limitWarned.current) {
                limitWarned.current = true;
                addLog("warn", "Firmware ESP32 versi lama — unggah ulang agar batas alarm & pengaman USB aktif.");
              }
            } else if (esp.limVen !== paramsRef.current.venAlarm) {
              espSend("T" + paramsRef.current.venAlarm + ";1");
            }
          }
        }
        if (runningRef.current && !esp) return; // menunggu sampel pertama
      }
      // Emergency → bekukan grafik (nilai terakhir memudar jadi kosong).
      if (emergencyRef.current) {
        pushGrafik(null, null, null, null);
        return;
      }
      // Standby (belum Start) → baseline 0 untuk Arteri & Vena, apa pun nilai
      // live dari ESP. Nilai sensor baru ditampilkan/di-monitor setelah Start.
      // Mode Uji PWM: saat pompa jalan (purge) tampilkan tekanan NYATA dari ESP
      // tanpa merekam sesi dan tanpa memicu alarm/EMG otomatis.
      if (!runningRef.current && purgingRef.current && pwmTestRef.current && esp) {
        const a = typeof esp.art === "number" ? esp.art : 0;
        const v = typeof esp.ven === "number" ? esp.ven : 0;
        const ar = typeof esp.artRaw === "number" ? esp.artRaw : a;
        const vr = typeof esp.venRaw === "number" ? esp.venRaw : v;
        pushGrafik(a, v, ar, vr);
        setMetrics({
          art: r2(a), artMed: r2(ar), artRaw: r2(ar),
          ven: r2(v), venMed: r2(vr), venRaw: r2(vr),
          rpm: esp.rpm ?? null,
          flow: typeof esp.flow === "number" ? Math.round(esp.flow) : null,
          block: !!esp.block,
        });
        return;
      }
      if (!runningRef.current) {
        emaArt.current = 0;
        emaVen.current = 0;
        artRawWin.current = [];
        venRawWin.current = [];
        pushGrafik(0, 0, 0, 0);
        return;
      }
      const P = paramsRef.current;
      sigT.current++;
      const t = sigT.current;

      let dispArt: number; // nilai terfilter untuk ditampilkan
      let dispVen: number;
      let rawArtVal: number; // sinyal mentah (pra-EWMA) untuk trace scope
      let rawVenVal: number;
      let medArtVal: number; // keluaran median (sebelum EWMA)
      let medVenVal: number;
      if (esp) {
        // ── Data nyata ESP32: firmware SUDAH memfilter (median+EWMA). Tidak
        //    difilter ulang di sini. artRaw/venRaw = sinyal pra-EWMA (pulsasi). ──
        dispArt = typeof esp.art === "number" ? esp.art : emaArt.current;
        dispVen = typeof esp.ven === "number" ? esp.ven : emaVen.current;
        rawArtVal = typeof esp.artRaw === "number" ? esp.artRaw : dispArt;
        rawVenVal = typeof esp.venRaw === "number" ? esp.venRaw : dispVen;
        medArtVal = rawArtVal; // artRaw/venRaw dari firmware = keluaran median pra-EWMA
        medVenVal = rawVenVal;
        emaArt.current = dispArt;
        emaVen.current = dispVen;
        if (esp.block && runningRef.current && !emergencyRef.current) {
          blockageActive.current = true;
          triggerEmergency("blockage");
        }
      } else {
        // ── Simulasi (tanpa hardware): filter dijalankan di JS. ──
        // Satu osilator BERSAMA → vena searah, arteri BERLAWANAN arah (saat vena
        // naik, arteri makin negatif). Bentuk denyut (sinus + harmonik + ayunan
        // lambat) agar naik-turun jelas dan tidak terlihat "buatan".
        const artMid = (P.artNormMin + P.artNormMax) / 2;
        const artHalf = (P.artNormMax - P.artNormMin) / 2;
        const venMid = (P.venNormMin + P.venNormMax) / 2;
        const venHalf = (P.venNormMax - P.venNormMin) / 2;
        if (blockageActive.current) {
          // Sumbatan: vena melonjak naik, arteri terjun makin negatif (menjauh, berlawanan).
          rawVenVal = venMid + venHalf * 0.8 + t * 2.2 + (Math.random() - 0.5) * 4;
          rawArtVal = artMid - artHalf * 0.8 - t * 2.2 + (Math.random() - 0.5) * 4;
        } else {
          const beat = t * 0.4; // laju denyut pompa
          const common =
            0.75 * Math.sin(beat) +
            0.22 * Math.sin(2.3 * beat + 0.7) + // harmonik → bentuk tidak murni sinus
            0.18 * Math.sin(t * 0.05); // ayunan baseline lambat
          rawVenVal = venMid + venHalf * 0.72 * common + (Math.random() - 0.5) * 3;
          rawArtVal = artMid - artHalf * 0.72 * common + (Math.random() - 0.5) * 3;
        }

        const medArt = medFilter(artRawWin.current, rawArtVal, MEDIAN_WIN);
        emaArt.current = ALPHA * medArt + (1 - ALPHA) * emaArt.current;
        const medVen = medFilter(venRawWin.current, rawVenVal, MEDIAN_WIN);
        emaVen.current = ALPHA * medVen + (1 - ALPHA) * emaVen.current;
        medArtVal = medArt;
        medVenVal = medVen;
        dispArt = emaArt.current;
        dispVen = emaVen.current;
      }

      pushGrafik(dispArt, dispVen, rawArtVal, rawVenVal);

      const av = r2(dispArt);
      const vv = r2(dispVen);
      // Keputusan alarm tetap pada mmHg bulat (sama seperti firmware: lround) agar batas tidak berubah.
      const avI = Math.round(dispArt);
      const vvI = Math.round(dispVen);
      const s: Sample = {
        art: av,
        artMed: r2(medArtVal),
        artRaw: r2(rawArtVal),
        ven: vv,
        venMed: r2(medVenVal),
        venRaw: r2(rawVenVal),
        rpm: esp ? esp.rpm ?? null : PUMP_RPM,
        flow:
          esp
            ? typeof esp.flow === "number" ? Math.round(esp.flow) : null
            : Math.round(rpmToFlow(PUMP_RPM)),
        block: esp ? !!esp.block : blockageActive.current,
        pwm: esp ? esp.pwm ?? null : null,
        pumpMode: esp ? (esp.pid ? "PID" : "Manual") : "Simulasi",
        sp: esp && esp.pid ? (typeof esp.sp === "number" ? esp.sp : pidRef.current.sp) : null,
      };
      lastSample.current = s;
      if (t % 5 === 0) setMetrics(s);

      // Alarm threshold → emergency otomatis (HANYA saat sesi berjalan;
      // sebelum Start, nilai live cuma dipantau, tidak memicu EMG).
      if (runningRef.current && !alarmActive.current && !emergencyRef.current) {
        if (avI < P.artAlarm || vvI > P.venAlarm) {
          alarmActive.current = true;
          triggerEmergency("threshold");
        }
      }

      if (Date.now() - lastLogTime.current > 10000) {
        lastLogTime.current = Date.now();
        addLog("ok", `t+${elapsedRef.current}s — Art ${fmtP(av)} mmHg · Ven ${fmtSigned(vv)} mmHg`);
      }
    }, SIGNAL_INTERVAL);
  }, []);

  /* ── Loop timer (1 s) ── */
  useEffect(() => {
    return steadyInterval(() => {
      setClock(nowTime());
      if (!runningRef.current || emergencyRef.current) return;

      // rekam sampel
      if (lastSample.current) {
        const s = lastSample.current;
        sessionData.current.push({
          ...s,
          clock: nowTime(),
          t: elapsedRef.current + 1,
          status: sampleStatus(s),
        });
        setDataCount(sessionData.current.length);
      }

      const next = elapsedRef.current + 1;
      setElapsed(next);

      if (!hwSession.current && !blockageActive.current && next >= blockageCountdown.current) {
        blockageActive.current = true;
        triggerEmergency("blockage");
        return;
      }
      if (next >= durationRef.current) {
        endSession();
      }
    }, 1000);
  }, []);

  /* Ekspor CSV/PDF dipindah ke tab Patient Monitoring (lihat sessionContext). */

  /* ── Nilai turunan tampilan ── */
  const totalSec = durationMin * 60;
  const pct = running || emergency ? Math.min(100, (elapsed / totalSec) * 100) : elapsed >= totalSec && totalSec > 0 ? 100 : (elapsed / totalSec) * 100;
  const remaining = Math.max(0, totalSec - elapsed);
  const timerText = emergency
    ? `${pad2(Math.floor(remaining / 60))}:${pad2(remaining % 60)}`
    : running
      ? `${pad2(Math.floor(remaining / 60))}:${pad2(remaining % 60)}`
      : elapsed >= totalSec && banner.type === "done"
        ? "00:00"
        : `${pad2(durationMin)}:00`;

  // Peak/Min = nilai tertinggi/terendah sinyal terfilter pada jendela grafik (~8 s).
  const windowRange = (data: { v: number | null }[]) => {
    const vals = data.map((d) => d.v).filter((v): v is number => v !== null);
    return vals.length
      ? { max: r2(Math.max(...vals)), min: r2(Math.min(...vals)) }
      : { max: 0, min: 0 };
  };
  const artWin = windowRange(artData);
  const venWin = windowRange(venData);

  const artRange = params.artNormMax - params.artNormMin;
  const venRange = params.venNormMax - params.venNormMin;
  const artBarPct = metrics ? Math.min(100, Math.max(0, ((metrics.art - params.artNormMin) / artRange) * 100)) : 0;
  const venBarPct = metrics ? Math.min(100, Math.max(0, ((metrics.ven - params.venNormMin) / venRange) * 100)) : 0;
  const artBarColor = metrics
    ? Math.round(metrics.art) < params.artAlarm
      ? "#dc2626"
      : metrics.art < params.artNormMin || metrics.art > params.artNormMax
        ? "#d97706"
        : "#3b82f6"
    : "#3b82f6";
  const venBarColor = metrics
    ? Math.round(metrics.ven) > params.venAlarm
      ? "#dc2626"
      : metrics.ven < params.venNormMin || metrics.ven > params.venNormMax
        ? "#d97706"
        : "#0d9488"
    : "#0d9488";

  const timerBarColor = emergency ? "#dc2626" : pct > 80 ? "#dc2626" : pct > 50 ? "#d97706" : "#3b82f6";
  const timerTextColor = emergency ? "text-red-600" : banner.type === "done" ? "text-cyan-600" : "text-amber-600";

  const bannerStyle: Record<BannerType, string> = {
    idle: "bg-white border-gray-200 text-gray-500",
    ok: "bg-emerald-50 border-emerald-200 text-emerald-700",
    emg: "bg-red-50 border-red-300 text-red-700",
    done: "bg-cyan-50 border-cyan-200 text-cyan-700",
  };
  const bannerDot: Record<BannerType, string> = {
    idle: "bg-gray-400",
    ok: "bg-emerald-500",
    emg: "bg-red-500 animate-pulse",
    done: "bg-cyan-500",
  };
  const logColor: Record<LogType, string> = {
    ok: "text-emerald-600",
    warn: "text-amber-600",
    err: "text-red-600",
    info: "text-blue-600",
    emg: "text-red-600 font-semibold",
  };
  const logTag: Record<LogType, string> = {
    ok: "[OK]", warn: "[WARN]", err: "[ERR]", info: "[INFO]", emg: "[EMG]",
  };

  return (
    <div className="space-y-4">
      {/* Error koneksi ESP */}
      {espError && (
        <div className="flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-4 py-2 text-sm text-red-700">
          <AlertTriangle className="w-4 h-4 flex-shrink-0" />
          {espError}
        </div>
      )}

      {/* Toast selesai */}
      {showToast && (
        <div className="flex items-center justify-center gap-2 rounded-lg border border-cyan-200 bg-cyan-50 px-4 py-2 text-sm font-medium text-cyan-700">
          <CheckCircle className="w-4 h-4" />
          Sesi selesai — data berhasil direkam.
        </div>
      )}

      {/* Banner alarm */}
      <div
        className={`flex items-center gap-2 rounded-lg border px-4 py-2 text-sm ${bannerStyle[banner.type]}`}
      >
        <span className={`w-2 h-2 rounded-full ${bannerDot[banner.type]}`} />
        {banner.msg}
      </div>

      {/* Baris konfigurasi pasien */}
      <Card className="border-blue-100 shadow-sm">
        <CardContent className="py-4 flex items-end gap-4 flex-wrap">
          <div className="flex flex-col gap-1">
            <label className="text-xs text-blue-700 font-medium">Nama Pasien</label>
            <Input
              value={patientName}
              onChange={(e) => setPatientName(e.target.value)}
              placeholder="(opsional)"
              disabled={locked}
              className="w-44 h-9"
            />
          </div>
          <div className="flex flex-col gap-1">
            <label className="text-xs text-blue-700 font-medium">Usia (tahun)</label>
            <Input
              type="number"
              min={1}
              max={120}
              value={patientAge}
              onChange={(e) => setPatientAge(e.target.value)}
              placeholder="–"
              disabled={locked}
              className="w-24 h-9"
            />
          </div>
          <div className="flex flex-col gap-1">
            <label className="text-xs text-blue-700 font-medium">Durasi (menit)</label>
            <Input
              type="number"
              min={1}
              max={60}
              value={durationMin}
              onChange={(e) => onDurationChange(e.target.value)}
              disabled={locked}
              className="w-24 h-9"
            />
          </div>
          <div className="text-xs text-gray-500 ml-auto max-w-xs leading-relaxed">
            Art: {params.artNormMax}~{params.artNormMin} | Ven: {fmtSigned(params.venNormMin)}~
            {fmtSigned(params.venNormMax)} | Alarm Art &lt;{params.artAlarm} | Ven &gt;
            {fmtSigned(params.venAlarm)}
          </div>
        </CardContent>
      </Card>

      {/* Timer sesi */}
      <Card className="border-blue-100 shadow-sm">
        <CardContent className="py-4 flex items-center gap-6">
          <div>
            <div className={`text-4xl font-semibold tabular-nums tracking-wider ${timerTextColor}`}>
              {timerText}
            </div>
            <div className="text-xs text-gray-400 mt-1">
              {banner.type === "done" ? "Data tersimpan" : "Durasi sesi"}
            </div>
          </div>
          <div className="flex-1">
            <div className="flex items-center justify-between mb-1">
              <span className="text-xs text-gray-500">
                {emergency
                  ? "EMERGENCY STOP"
                  : running
                    ? `Berjalan — sisa ${Math.floor(remaining / 60)}m ${remaining % 60}s`
                    : banner.type === "done"
                      ? "Sesi selesai"
                      : "Belum dimulai"}
              </span>
              <span className="text-xs font-semibold text-amber-600 tabular-nums">
                {Math.round(pct)}%
              </span>
            </div>
            <div className="w-full h-2 rounded-full bg-blue-50 overflow-hidden">
              <div
                className="h-full rounded-full transition-all"
                style={{ width: `${pct}%`, background: timerBarColor }}
              />
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Gelombang Arteri & Vena (dua kolom bersebelahan, grafik dibuat tinggi) */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <SignalPanel
          title="Tekanan Arteri"
          color="#3b82f6"
          accentClass="text-blue-700"
          borderClass="border-blue-100"
          data={artData}
          yMin={artYMin}
          yMax={artYMax}
          value={running && metrics ? metrics.art : 0}
          peak={running && metrics ? artWin.max : 0}
          min={running && metrics ? artWin.min : 0}
          raw={running && metrics ? metrics.artRaw : 0}
          signed={false}
          setpoint={running && pumpMode === "pid" && hwSession.current ? pid.sp : null}
          cursor={running ? (sweepIdx.current + N - 1) % N : null}
          live={espLive} lost={emergency && hwSession.current && !espLive}
        />
        <SignalPanel
          title="Tekanan Vena"
          color="#0d9488"
          accentClass="text-teal-700"
          borderClass="border-teal-100"
          data={venData}
          yMin={venYMin}
          yMax={venYMax}
          value={running && metrics ? metrics.ven : 0}
          peak={running && metrics ? venWin.max : 0}
          min={running && metrics ? venWin.min : 0}
          raw={running && metrics ? metrics.venRaw : 0}
          signed
          cursor={running ? (sweepIdx.current + N - 1) % N : null}
          live={espLive} lost={emergency && hwSession.current && !espLive}
        />
      </div>

      {/* Baris bawah: Pompa, Threshold, Filter */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* Blood pump */}
        <Card className="border-blue-100 shadow-sm">
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center text-sm text-blue-700">
              <Gauge className="w-4 h-4 mr-2" />
              Blood Pump (Peristaltik)
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="flex items-center gap-4">
              <div>
                <div className="text-3xl font-semibold text-amber-600 tabular-nums">
                  {running
                    ? hwSession.current ? metrics?.rpm ?? "—" : PUMP_RPM
                    : emergency && (RPM_SENSOR_READY || !hwSession.current) ? 0 : "—"}
                </div>
                <div className="text-xs text-gray-400">RPM</div>
              </div>
              <div className="flex-1 pl-4 border-l border-blue-100">
                <Badge
                  variant="outline"
                  className={
                    emergency
                      ? "text-red-600 border-red-300"
                      : running
                        ? "text-emerald-600 border-emerald-200"
                        : "text-amber-600 border-amber-200"
                  }
                >
                  <span
                    className={`w-1.5 h-1.5 rounded-full mr-1 ${
                      emergency ? "bg-red-500 animate-pulse" : running ? "bg-emerald-500" : "bg-amber-500"
                    }`}
                  />
                  {emergency ? "EMERGENCY" : running ? "Aktif" : "Standby"}
                </Badge>
                <div className="text-xs text-gray-400 mt-2">Laju alir</div>
                <div className="text-sm font-semibold text-amber-600">
                  {running
                    ? hwSession.current ? metrics?.flow?.toFixed(0) ?? "—" : rpmToFlow(PUMP_RPM).toFixed(1)
                    : emergency && (RPM_SENSOR_READY || !hwSession.current) ? "0.0" : "—"} mL/min
                </div>
              </div>
            </div>
            <div className="flex gap-2">
              {emergency ? (
                <Button
                  onClick={resetSession}
                  className="flex-1 bg-cyan-500 hover:bg-cyan-600 text-white"
                >
                  <RotateCcw className="w-4 h-4 mr-1" />
                  Reset &amp; Mulai Ulang
                </Button>
              ) : running ? (
                <Button disabled className="flex-1" variant="secondary">
                  <Lock className="w-4 h-4 mr-1" />
                  Berjalan...
                </Button>
              ) : purging ? (
                <Button
                  onClick={() => stopPurge(false)}
                  className="flex-1 bg-amber-500 hover:bg-amber-600 text-white"
                >
                  <Droplets className="w-4 h-4 mr-1" />
                  Stop Purge
                </Button>
              ) : (
                <>
                  <Button
                    onClick={startSession}
                    className="flex-1 bg-blue-500 hover:bg-blue-600 text-white"
                  >
                    <Play className="w-4 h-4 mr-1" />
                    Start
                  </Button>
                  <Button
                    onClick={startPurge}
                    disabled={!espConnected}
                    variant="outline"
                    className="border-amber-300 text-amber-600 hover:bg-amber-50"
                    title="Jalankan pompa untuk mengosongkan selang (tanpa sesi HD)"
                  >
                    <Droplets className="w-4 h-4 mr-1" />
                    Purge
                  </Button>
                </>
              )}
              <Button
                onClick={() => triggerEmergency("manual")}
                disabled={emergency}
                variant="outline"
                className={`border-red-300 text-red-600 hover:bg-red-50 ${emergency ? "animate-pulse" : ""}`}
              >
                <AlertTriangle className="w-4 h-4 mr-1" />
                EMG
              </Button>
            </div>
            {!emergency && (
              <PidBox
                mode={pumpMode}
                setMode={setPumpMode}
                pid={pid}
                setPid={setPid}
                running={running}
                connected={espConnected}
                pwmNow={metrics?.pwm}
                spActive={metrics?.sp}
                artAlarm={params.artAlarm}
                manualPwm={manualPwm}
                setManualPwm={(v) => {
                  setManualPwm(v);
                  if (running && pumpMode === "manual" && hwSession.current) {
                    espSend("V" + v);
                    addLog("info", `PWM manual diubah → ${v}`);
                  }
                }}
                onApply={(p) => {
                  if (pumpMode === "pid" && hwSession.current) {
                    espSend(pidCommand(p));
                    addLog("info", `Parameter PID diubah: ${pidSummary(p)}.`);
                  }
                }}
              />
            )}
            {!running && !emergency && (
              <div className="pt-1 space-y-2">
                {/* Kecepatan pompa */}
                <div>
                  <div className="flex items-center justify-between text-xs mb-1">
                    <span className="flex items-center gap-1 text-amber-600">
                      <Droplets className="w-3 h-3" />
                      Kecepatan pompa saat Purge
                    </span>
                    <span className="font-semibold text-amber-600">
                      {purgeSpeed}% · PWM {Math.round((purgeSpeed / 100) * 255)}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={pwmTest ? 0 : 30}
                    max={100}
                    step={pwmTest ? 1 : 5}
                    value={purgeSpeed}
                    onChange={(e) => {
                      const pct = Number(e.target.value);
                      setPurgeSpeed(pct);
                      // Saat purge non-pulse, ubah live. Saat pulse, pulseTick yang pakai nilai baru.
                      if (purging && (pwmTest || !purgePulse)) {
                        const pwm = Math.round((pct / 100) * 255);
                        espSend("V" + pwm);
                        if (pwmTest) {
                          setBlockageText(`Mode Uji PWM ${pwm}`);
                          addLog("info", `PWM diubah → ${pwm}`);
                        }
                      }
                    }}
                    className="w-full accent-amber-500 cursor-pointer"
                  />
                </div>

                {/* Durasi auto-stop */}
                <div className="flex items-center justify-between text-xs">
                  <span className="flex items-center gap-1 text-amber-600">
                    <Clock className="w-3 h-3" />
                    Durasi purge (auto-stop)
                  </span>
                  <div className="flex items-center gap-1">
                    <input
                      type="number"
                      min={5}
                      max={pwmTest ? 600 : 120}
                      step={5}
                      value={purgeDuration}
                      disabled={purging}
                      onChange={(e) => {
                        let s = parseInt(e.target.value, 10);
                        if (isNaN(s)) s = 30;
                        s = Math.max(5, Math.min(pwmTest ? 600 : 120, s));
                        setPurgeDuration(s);
                      }}
                      className="w-16 text-right border border-amber-200 rounded px-1 py-0.5 disabled:opacity-50"
                    />
                    <span className="text-gray-400">dtk</span>
                  </div>
                </div>

                {/* Toggle Pulse */}
                <label className="flex items-center justify-between text-xs cursor-pointer select-none">
                  <span className="flex items-center gap-1 text-amber-600">
                    <Waves className="w-3 h-3" />
                    Mode Pulse (hentak ON/OFF — lebih bersih)
                  </span>
                  <input
                    type="checkbox"
                    checked={purgePulse}
                    disabled={purging}
                    onChange={(e) => setPurgePulse(e.target.checked)}
                    className="accent-amber-500 w-4 h-4 cursor-pointer disabled:opacity-50"
                  />
                </label>

                {/* Toggle Mode Uji PWM */}
                <label className="flex items-center justify-between text-xs cursor-pointer select-none">
                  <span className="flex items-center gap-1 text-amber-600">
                    <Waves className="w-3 h-3" />
                    Mode Uji PWM (tekanan live, tanpa pulse)
                  </span>
                  <input
                    type="checkbox"
                    checked={pwmTest}
                    disabled={purging}
                    onChange={(e) => {
                      const on = e.target.checked;
                      setPwmTest(on);
                      if (!on) setPurgeDuration((d) => Math.min(d, 120));
                    }}
                    className="accent-amber-500 w-4 h-4 cursor-pointer disabled:opacity-50"
                  />
                </label>

                <p className="text-[11px] text-gray-400">
                  Pulse menyentak {PULSE_ON_MS}ms ON / {PULSE_OFF_MS}ms OFF (relay tetap tersambung).
                  Slug udara menyapu tetesan membandel lebih efektif daripada aliran rata.
                </p>
              </div>
            )}
            {locked && (
              <p className="text-xs text-gray-400 flex items-center gap-1">
                <Lock className="w-3 h-3" />
                Sesi berjalan — gunakan EMG untuk berhenti
              </p>
            )}
          </CardContent>
        </Card>

        {/* Threshold */}
        <Card className="border-blue-100 shadow-sm">
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center text-sm text-blue-700">
              <SlidersHorizontal className="w-4 h-4 mr-2" />
              Batas Threshold
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="grid grid-cols-2 gap-2 pb-3 border-b border-dashed border-gray-200">
              <ThField label="Arteri min" value={params.artNormMin} onChange={(v) => updateParam("artNormMin", v)} disabled={locked} />
              <ThField label="Arteri max" value={params.artNormMax} onChange={(v) => updateParam("artNormMax", v)} disabled={locked} />
              <ThField label="Vena min" value={params.venNormMin} onChange={(v) => updateParam("venNormMin", v)} disabled={locked} />
              <ThField label="Vena max" value={params.venNormMax} onChange={(v) => updateParam("venNormMax", v)} disabled={locked} />
              <ThField label="Alarm Art <" value={params.artAlarm} onChange={(v) => updateParam("artAlarm", v)} disabled={locked} />
              <ThField label="Alarm Ven >" value={params.venAlarm} onChange={(v) => updateParam("venAlarm", v)} disabled={locked} />
            </div>

            <div>
              <div className="flex justify-between text-xs">
                <span className="text-blue-600 font-medium">Arteri</span>
                <span className="text-gray-400">{params.artNormMax} ~ {params.artNormMin} mmHg</span>
              </div>
              <div className="w-full h-1.5 rounded-full bg-blue-50 overflow-hidden mt-1">
                <div className="h-full rounded-full transition-all" style={{ width: `${artBarPct}%`, background: artBarColor }} />
              </div>
              <div className="flex justify-between text-[10px] text-gray-400 mt-0.5">
                <span>{params.artNormMin}</span>
                <span className="text-blue-600">{metrics ? fmtP(metrics.art) : "—"}</span>
                <span>{params.artNormMax}</span>
              </div>
            </div>

            <div>
              <div className="flex justify-between text-xs">
                <span className="text-teal-600 font-medium">Vena</span>
                <span className="text-gray-400">{fmtSigned(params.venNormMin)} ~ {fmtSigned(params.venNormMax)} mmHg</span>
              </div>
              <div className="w-full h-1.5 rounded-full bg-teal-50 overflow-hidden mt-1">
                <div className="h-full rounded-full transition-all" style={{ width: `${venBarPct}%`, background: venBarColor }} />
              </div>
              <div className="flex justify-between text-[10px] text-gray-400 mt-0.5">
                <span>{fmtSigned(params.venNormMin)}</span>
                <span className="text-teal-600">{metrics ? fmtSigned(metrics.ven) : "—"}</span>
                <span>{fmtSigned(params.venNormMax)}</span>
              </div>
            </div>

            <div>
              <div className="text-xs text-gray-400 mb-1">Sumbatan pipa</div>
              <Badge
                variant="outline"
                className={
                  blockageState === "emg"
                    ? "text-red-600 border-red-300"
                    : blockageState === "on"
                      ? "text-emerald-600 border-emerald-200"
                      : "text-amber-600 border-amber-200"
                }
              >
                <span
                  className={`w-1.5 h-1.5 rounded-full mr-1 ${
                    blockageState === "emg" ? "bg-red-500 animate-pulse" : blockageState === "on" ? "bg-emerald-500" : "bg-amber-500"
                  }`}
                />
                {blockageText}
              </Badge>
            </div>

            <div className="text-[11px] text-gray-400 pt-2 border-t border-gray-100">
              Alarm: Art &lt;{params.artAlarm} | Ven &gt;{fmtSigned(params.venAlarm)} mmHg
            </div>
          </CardContent>
        </Card>

        {/* Filter */}
        <Card className="border-blue-100 shadow-sm">
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center text-sm text-blue-700">
              <Waves className="w-4 h-4 mr-2" />
              Nilai Filter
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="grid grid-cols-2 gap-x-4 gap-y-3">
              <FVal label="Arteri — Median" value={metrics ? metrics.artMed : null} className="text-blue-700" />
              <FVal label="Arteri — EWMA" value={metrics ? metrics.art : null} className="text-blue-700" />
              <div className="col-span-2 h-px bg-gray-100" />
              <FVal label="Vena — Median" value={metrics ? metrics.venMed : null} className="text-teal-700" signed />
              <FVal label="Vena — EWMA" value={metrics ? metrics.ven : null} className="text-teal-700" signed />
              <div className="col-span-2 h-px bg-gray-100" />
              <div className="flex flex-col">
                <span className="text-xs text-gray-400">Laju data</span>
                <span className="text-base font-semibold text-gray-600 tabular-nums">{SAMPLE_RATE}</span>
              </div>
              <div className="flex flex-col">
                <span className="text-xs text-gray-400">ADC resolusi</span>
                <span className="text-base font-semibold text-gray-600 tabular-nums">{ADC_RES}</span>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Status data (ekspor dipindah ke tab Patient Monitoring) */}
      <div className="flex items-center justify-end gap-2">
        <span className="text-xs text-gray-400">
          {dataCount} baris data terekam — ekspor CSV/PDF ada di tab Patient Monitoring
        </span>
      </div>

      {/* Log */}
      <Card className="border-blue-100 shadow-sm">
        <CardContent className="py-3">
          <div className="font-mono text-xs leading-relaxed space-y-0.5">
            {logLines.map((l, idx) => (
              <div key={idx}>
                <span className={logColor[l.type]}>{logTag[l.type]}</span>{" "}
                <span className="text-gray-400">{l.ts}</span>{" "}
                <span className="text-gray-600">— {l.msg}</span>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

function pad2(n: number) {
  return String(n).padStart(2, "0");
}

/* ── Panel sinyal (gelombang + angka) ── */
function SignalPanel({
  title,
  color,
  accentClass,
  borderClass,
  data,
  yMin,
  yMax,
  value,
  peak,
  min,
  raw,
  signed,
  live, lost,
  setpoint,
  cursor,
}: {
  title: string;
  color: string;
  accentClass: string;
  borderClass: string;
  data: { i: number; v: number | null; raw: number | null }[];
  yMin: number;
  yMax: number;
  value: number | null;
  peak: number | null;
  min: number | null;
  raw: number | null;
  signed: boolean;
  live?: boolean; lost?: boolean;
  setpoint?: number | null;
  cursor?: number | null;
}) {
  const fmt = (n: number | null) =>
    n === null ? "—" : signed ? fmtSigned(n) : fmtP(n);
  // Zoom otomatis: sumbu-Y mengikuti rentang data di grafik (min. 10 mmHg) agar
  // naik-turun kecil terlihat. "Penuh" = rentang tetap dari ambang alarm.
  const [autoY, setAutoY] = useState(true);
  const [dMin, dMax] = (() => {
    if (!autoY) return [yMin, yMax];
    const vals: number[] = [];
    for (const d of data) {
      if (d.v !== null) vals.push(d.v);
      if (d.raw !== null) vals.push(d.raw);
    }
    if (setpoint != null) vals.push(setpoint);
    if (!vals.length) return [yMin, yMax];
    let lo = Math.min(...vals), hi = Math.max(...vals);
    if (hi - lo < 10) { const m = (lo + hi) / 2; lo = m - 5; hi = m + 5; }
    const pad = (hi - lo) * 0.15; lo -= pad; hi += pad;
    const span = hi - lo;
    const step = span <= 20 ? 2 : span <= 50 ? 5 : span <= 100 ? 10 : 20;
    return [Math.floor(lo / step) * step, Math.ceil(hi / step) * step];
  })();
  return (
    <Card className={`${borderClass} shadow-sm`}>
      <CardHeader className="pb-2">
        <CardTitle className="flex items-center justify-between">
          <span className={`flex items-center text-sm ${accentClass}`}>
            <Activity className="w-4 h-4 mr-2" />
            {title}
          </span>
          <span className="flex items-center gap-1">
            <Badge
              variant="outline"
              className={`text-[10px] ${live ? "text-emerald-600 border-emerald-300" : lost ? "text-red-600 border-red-300" : "text-amber-600 border-amber-300"}`}
            >
              {live ? "● LIVE sensor" : lost ? "● Terputus" : "● Simulasi"}
            </Badge>
            <Badge variant="outline" className={`${accentClass} border-current/20 text-[10px]`}>
              Raw · Filter
            </Badge>
            <button
              type="button"
              onClick={() => setAutoY((z) => !z)}
              className={`text-[10px] px-2 py-0.5 rounded-md border ${autoY ? "bg-gray-800 text-white border-gray-800" : "text-gray-600 border-gray-300"}`}
              title="Zoom otomatis mengikuti data / skala penuh dari ambang alarm"
            >
              {autoY ? "Zoom: Auto" : "Zoom: Penuh"}
            </button>
          </span>
        </CardTitle>
      </CardHeader>
      <CardContent>
        <div className="flex gap-3">
          <div className="flex flex-col justify-between min-w-[64px]">
            <div>
              <div className={`text-3xl font-semibold tabular-nums leading-none ${accentClass}`}>
                {fmt(value)}
              </div>
              <div className="text-xs text-gray-400 mt-1">mmHg</div>
            </div>
            <div className="space-y-1 mt-2">
              <div>
                <div className={`text-sm font-medium tabular-nums ${accentClass}`}>{fmt(peak)}</div>
                <div className="text-[10px] text-gray-400">Peak</div>
              </div>
              <div>
                <div className={`text-sm font-medium tabular-nums ${accentClass}`}>{fmt(min)}</div>
                <div className="text-[10px] text-gray-400">Min</div>
              </div>
              <div>
                <div className="text-sm font-medium tabular-nums text-gray-400">
                  {raw === null ? "—" : fmtP(raw)}
                </div>
                <div className="text-[10px] text-gray-400">Raw (mmHg)</div>
              </div>
            </div>
          </div>
          <div className="flex-1 h-[280px] bg-white rounded-lg border border-gray-200 p-1">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={data} margin={{ top: 8, right: 12, bottom: 24, left: 6 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e5e7eb" />
                <XAxis
                  dataKey="i"
                  type="number"
                  domain={[0, N - 1]}
                  ticks={[0, 20, 40, 60, 80, N - 1]}
                  tickFormatter={(v: number) => String(Math.round(v))}
                  tick={{ fontSize: 9, fill: "#94a3b8" }}
                  height={24}
                  label={{
                    value: "Sapuan kiri → kanan (~80 ms/sampel, 1 layar ≈ 8 s)",
                    position: "insideBottom",
                    offset: -6,
                    style: { fontSize: 10, fill: "#94a3b8" },
                  }}
                />
                <YAxis
                  domain={[dMin, dMax]}
                  allowDataOverflow
                  width={46}
                  tick={{ fontSize: 9, fill: "#94a3b8" }}
                  tickCount={9}
                  tickFormatter={(v: number) => String(Math.round(v * 10) / 10).replace(".", ",")}
                  label={{
                    value: "mmHg",
                    angle: -90,
                    position: "insideLeft",
                    offset: 14,
                    style: { fontSize: 10, fill: "#94a3b8" },
                  }}
                />
                <ReferenceLine y={0} stroke="#94a3b8" strokeDasharray="4 2" strokeWidth={1} />
                {cursor != null && (
                  <ReferenceLine x={cursor} stroke={color} strokeOpacity={0.5} strokeWidth={1} />
                )}
                {setpoint != null && (
                  <ReferenceLine
                    y={setpoint}
                    stroke="#8b5cf6"
                    strokeDasharray="6 3"
                    strokeWidth={1.5}
                    label={{ value: `SP ${setpoint}`, position: "right", fontSize: 9, fill: "#8b5cf6" }}
                  />
                )}
                <Line
                  type="monotone"
                  dataKey="raw"
                  stroke={color}
                  strokeOpacity={0.3}
                  strokeWidth={1}
                  dot={false}
                  isAnimationActive={false}
                  connectNulls={false}
                />
                <Line
                  type="monotone"
                  dataKey="v"
                  stroke={color}
                  strokeWidth={2}
                  dot={false}
                  isAnimationActive={false}
                  connectNulls={false}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

/* ── Input threshold kecil ── */
/* Panel kendali pompa: PID tekanan arteri (bawaan); PWM manual hanya lewat Mode teknisi. */
function PidBox({
  mode, setMode, pid, setPid, running, connected, pwmNow, spActive, artAlarm, onApply, manualPwm, setManualPwm,
}: {
  mode: "manual" | "pid";
  setMode: (m: "manual" | "pid") => void;
  pid: PidParams;
  setPid: (p: PidParams) => void;
  running: boolean;
  connected: boolean;
  pwmNow: number | null | undefined;
  spActive: number | null | undefined; // setpoint yang dilaporkan firmware
  artAlarm: number;
  onApply: (p: PidParams) => void;
  manualPwm: number;
  setManualPwm: (v: number) => void;
}) {
  const [draft, setDraft] = useState(pid);
  const [pwmDraft, setPwmDraft] = useState(manualPwm);
  useEffect(() => setPwmDraft(manualPwm), [manualPwm]);
  useEffect(() => setDraft(pid), [pid]);
  const err = pidError(draft, artAlarm);
  const dirty = JSON.stringify(draft) !== JSON.stringify(pid);

  const apply = (d: PidParams) => {
    if (pidError(d, artAlarm)) return;
    setPid(d);
    if (running) onApply(d);
  };
  const change = (k: keyof PidParams, raw: string) => {
    let v = parseFloat(raw);
    if (k === "sp" && v > 0) v = -v; // setpoint arteri selalu negatif: ketik 50 → −50
    const d = { ...draft, [k]: v };
    setDraft(d);
    // Sebelum Start: langsung tersimpan. Saat sesi: tunggu Terapkan / Enter.
    if (!running && !pidError(d, artAlarm)) setPid(d);
  };
  const field = (k: keyof PidParams, label: string, step: number) => (
    <label className="flex flex-col gap-0.5">
      <span className="text-[10px] text-gray-400">{label}</span>
      <input
        type="number"
        step={step}
        value={Number.isFinite(draft[k]) ? draft[k] : ""}
        onChange={(e) => change(k, e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && running) apply(draft);
        }}
        className={`w-full text-right border rounded px-1 py-0.5 text-xs ${
          running && draft[k] !== pid[k] ? "border-amber-400 bg-amber-50" : "border-violet-200"
        }`}
      />
    </label>
  );
  return (
    <div className="rounded-md border border-violet-100 bg-violet-50/40 p-2 space-y-2">
      <div className="flex items-center justify-between text-xs">
        <span className="flex items-center gap-1 text-violet-700 font-medium">
          <SlidersHorizontal className="w-3 h-3" />
          Kendali pompa
        </span>
        <span
          className={`px-2 py-0.5 rounded text-[11px] font-medium ${
            mode === "pid" ? "bg-violet-500 text-white" : "bg-amber-500 text-white"
          }`}
        >
          {mode === "pid" ? "PID (bawaan)" : "Manual (teknisi)"}
        </span>
      </div>
      {mode === "manual" ? (
        <div className="space-y-1">
          <p className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded px-1.5 py-1">
            Mode teknisi: PWM tetap tanpa umpan balik. Hanya untuk pemetaan PWM, pengujian, atau
            cadangan bila sensor arteri bermasalah. Tekanan tidak dijaga pada setpoint.
          </p>
          <div className="flex items-center justify-between text-[11px]">
            <span className="text-gray-500">PWM manual (Start &amp; selama sesi)</span>
            <span className="font-semibold text-violet-700">
              PWM {pwmDraft} · {Math.round((pwmDraft / 255) * 100)}%
            </span>
          </div>
          <input
            type="range"
            min={0}
            max={255}
            step={1}
            value={pwmDraft}
            onChange={(e) => {
              const v = Number(e.target.value);
              setPwmDraft(v);
              if (!running) setManualPwm(v); // sebelum Start langsung tersimpan
            }}
            onMouseUp={() => running && setManualPwm(pwmDraft)}
            onTouchEnd={() => running && setManualPwm(pwmDraft)}
            onKeyUp={() => running && setManualPwm(pwmDraft)}
            className="w-full accent-violet-500 cursor-pointer"
          />
          <p className="text-[11px] text-gray-500">
            {running ? <>PWM aktual: <b className="text-violet-700">{pwmNow ?? "—"}</b> · lepas geseran untuk mengirim</> : "Kecepatan tetap tanpa umpan balik (open-loop)."}
          </p>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-3 gap-1">
            {field("sp", "Setpoint arteri (mmHg)", 5)}
            {field("kp", "Kp (PWM/mmHg)", 0.1)}
            {field("ki", "Ki (PWM/mmHg·s)", 0.05)}
            {field("kd", "Kd (PWM·s/mmHg)", 0.05)}
            {field("min", "PWM min", 5)}
            {field("max", "PWM max", 5)}
          </div>
          {err && <p className="text-[11px] text-red-600">{err}</p>}
          {running ? (
            <>
              <div className="flex items-center justify-between text-[11px]">
                <span className="text-gray-500">
                  Aktif di ESP: SP <b className="text-violet-700">{spActive ?? "—"}</b> mmHg · PWM{" "}
                  <b className="text-violet-700">{pwmNow ?? "—"}</b>
                </span>
                <Button
                  size="sm"
                  disabled={!!err || !dirty}
                  onClick={() => apply(draft)}
                  className="h-6 px-2 text-[11px] bg-violet-500 hover:bg-violet-600 text-white"
                >
                  Terapkan
                </Button>
              </div>
              {dirty && !err && (
                <p className="text-[11px] text-amber-700 bg-amber-50 border border-amber-200 rounded px-1.5 py-1">
                  Perubahan belum dikirim — tekan <b>Terapkan</b> atau Enter.
                </p>
              )}
            </>
          ) : (
            <p className="text-[11px] text-gray-500">
              Tersimpan otomatis. Umpan balik: tekanan arteri (EWMA, 10 Hz). Setpoint bisa diketik tanpa tanda minus.
            </p>
          )}
          {!connected && <p className="text-[11px] text-amber-600">PID hanya berjalan dengan ESP tersambung (tidak pada mode simulasi).</p>}
        </>
      )}
      <label
        className={`flex items-center gap-1.5 pt-1 border-t border-violet-100 text-[11px] text-gray-500 ${
          running ? "opacity-60" : "cursor-pointer"
        }`}
        title={running ? "Mode hanya bisa diganti sebelum Start" : undefined}
      >
        <input
          type="checkbox"
          checked={mode === "manual"}
          disabled={running}
          onChange={(e) => setMode(e.target.checked ? "manual" : "pid")}
          className="accent-amber-500"
        />
        Mode teknisi (PWM manual)
      </label>
    </div>
  );
}

function ThField({
  label,
  value,
  onChange,
  disabled,
}: {
  label: string;
  value: number;
  onChange: (v: string) => void;
  disabled: boolean;
}) {
  return (
    <label className="flex flex-col gap-0.5">
      <span className="text-[10px] text-gray-400">{label}</span>
      <input
        type="number"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        disabled={disabled}
        className="w-full border border-gray-200 rounded px-1.5 py-1 text-xs font-semibold text-center tabular-nums outline-none focus:border-blue-400 disabled:opacity-50 disabled:bg-gray-50"
      />
    </label>
  );
}

/* ── Nilai filter ── */
function FVal({
  label,
  value,
  className,
  signed,
}: {
  label: string;
  value: number | null;
  className: string;
  signed?: boolean;
}) {
  return (
    <div className="flex flex-col">
      <span className="text-xs text-gray-400">{label}</span>
      <span className={`text-lg font-semibold tabular-nums ${className}`}>
        {value === null ? "—" : signed ? fmtSigned(value) : fmtP(value)}
      </span>
    </div>
  );
}
