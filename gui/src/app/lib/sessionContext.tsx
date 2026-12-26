/* ──────────────────────────────────────────────────────────────
   sessionContext.tsx — Data pasien & hasil sesi yang DIBAGI ke seluruh app.

   - Biodata pasien (nama, usia) diisi di tab Hemodialysis Monitor,
     lalu ikut tampil di tab Patient Monitoring.
   - Hasil sesi (deret sampel) direkam oleh Hemodialysis Monitor.
   - Ekspor CSV & PDF dipicu dari tab Patient Monitoring.
   ────────────────────────────────────────────────────────────── */

import {
  createContext,
  useContext,
  useRef,
  useState,
  type MutableRefObject,
  type ReactNode,
} from "react";

export type ResultRow = {
  clock: string;
  t: number;
  art: number;
  artMed: number;
  artRaw: number;
  ven: number;
  venMed: number;
  venRaw: number;
  rpm: number | null; // null = tidak diukur
  flow: number | null;
  pwm?: number | null; // PWM pompa dari firmware
  pumpMode?: string; // "Manual" | "PID"
  sp?: number | null; // setpoint PID saat itu (mmHg)
  status: string;
};

export type SessionMeta = {
  sessionStart: string;
  durationMin: number;
  artNormMin: number;
  artNormMax: number;
  venNormMin: number;
  venNormMax: number;
  artAlarm: number;
  venAlarm: number;
  mlPerRev: number;
  pumpCtl?: string; // ringkasan kendali pompa (manual / parameter PID)
};

const defaultMeta: SessionMeta = {
  sessionStart: "-",
  durationMin: 0,
  artNormMin: -150,
  artNormMax: -50,
  venNormMin: 80,
  venNormMax: 180,
  artAlarm: -200,
  venAlarm: 250,
  mlPerRev: 3.9,
};

type SessionContextValue = {
  patientName: string;
  setPatientName: (s: string) => void;
  patientAge: string;
  setPatientAge: (s: string) => void;
  resultsRef: MutableRefObject<ResultRow[]>;
  metaRef: MutableRefObject<SessionMeta>;
  dataVersion: number; // naik tiap data berubah → memicu render tab lain
  bumpData: () => void;
  clearData: () => void;
  exportCSV: () => boolean; // false bila belum ada data
  exportPDF: () => boolean;
};

const Ctx = createContext<SessionContextValue | null>(null);

export function useSession(): SessionContextValue {
  const c = useContext(Ctx);
  if (!c) throw new Error("useSession harus dipakai di dalam <SessionProvider>");
  return c;
}

function csvCell(v: string | number) {
  const s = String(v);
  return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}

function stamp() {
  const pad = (n: number) => String(n).padStart(2, "0");
  const now = new Date();
  return `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}_${pad(now.getHours())}${pad(now.getMinutes())}`;
}

function triggerDownload(blob: Blob, filename: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    URL.revokeObjectURL(a.href);
    a.remove();
  }, 0);
}

/** ringkasan min/maks/rata untuk laporan */
function summarize(rows: ResultRow[]) {
  if (rows.length === 0) return null;
  const col = (k: "art" | "ven" | "rpm" | "flow") => rows.map((r) => r[k]).filter((v): v is number => v != null);
  const stat = (arr: number[]) => ({
    min: Math.min(...arr),
    max: Math.max(...arr),
    avg: arr.reduce((a, b) => a + b, 0) / arr.length,
  });
  return {
    n: rows.length,
    art: stat(col("art")),
    ven: stat(col("ven")),
    rpm: stat(col("rpm")),
    flow: stat(col("flow")),
    alarms: rows.filter((r) => r.status === "ALARM" || r.status === "Tersumbat").length,
  };
}

export function SessionProvider({ children }: { children: ReactNode }) {
  const [patientName, setPatientName] = useState("");
  const [patientAge, setPatientAge] = useState("");
  const [dataVersion, setDataVersion] = useState(0);
  const resultsRef = useRef<ResultRow[]>([]);
  const metaRef = useRef<SessionMeta>({ ...defaultMeta });

  const bumpData = () => setDataVersion((v) => v + 1);
  const clearData = () => {
    resultsRef.current = [];
    bumpData();
  };

  function exportCSV(): boolean {
    const rows = resultsRef.current;
    if (rows.length === 0) return false;
    const m = metaRef.current;
    const nama = patientName.trim() || "Tanpa Nama";
    const usia = patientAge.trim() || "-";
    const D = ",";
    const NL = "\r\n";
    const meta: (string | number)[][] = [
      ["Laporan Monitor Hemodinamik"],
      ["Nama Pasien", nama],
      ["Usia (tahun)", usia],
      ["Waktu mulai", m.sessionStart],
      ["Durasi diset (menit)", m.durationMin],
      ["Arteri normal (mmHg)", `${m.artNormMax} s/d ${m.artNormMin}`],
      ["Vena normal (mmHg)", `${m.venNormMin} s/d ${m.venNormMax}`],
      ["Alarm Arteri (mmHg)", `< ${m.artAlarm}`],
      ["Alarm Vena (mmHg)", `> ${m.venAlarm}`],
      ["Kalibrasi pompa (mL/putaran)", m.mlPerRev],
      ["Kendali pompa", m.pumpCtl ?? "Manual PWM 255"],
      ["Jumlah baris data", rows.length],
      [],
    ];
    const header = [
      "Jam", "Detik", "Arteri EWMA (mmHg)", "Arteri Median", "Arteri Raw ADC",
      "Vena EWMA (mmHg)", "Vena Median", "Vena Raw ADC", "RPM", "Flow perkiraan (mL/min)", "PWM", "Mode Pompa", "Setpoint PID (mmHg)", "Status",
    ];
    const out = ["sep=,"];
    meta.forEach((r) => out.push(r.map(csvCell).join(D)));
    out.push(header.map(csvCell).join(D));
    rows.forEach((r) =>
      out.push(
        [r.clock, r.t, r.art, r.artMed, r.artRaw, r.ven, r.venMed, r.venRaw, r.rpm ?? "", r.flow ?? "", r.pwm ?? "", r.pumpMode ?? "", r.sp ?? "", r.status]
          .map(csvCell)
          .join(D),
      ),
    );
    const blob = new Blob(["﻿" + out.join(NL)], { type: "text/csv;charset=utf-8;" });
    const safe = nama.replace(/[^a-zA-Z0-9]+/g, "_");
    triggerDownload(blob, `Hemodialisis_${safe}_${stamp()}.csv`);
    return true;
  }

  function exportPDF(): boolean {
    const rows = resultsRef.current;
    if (rows.length === 0) return false;
    const m = metaRef.current;
    const s = summarize(rows)!;
    const nama = patientName.trim() || "Tanpa Nama";
    const usia = patientAge.trim() || "-";
    const tgl = new Date().toLocaleString("id-ID");
    const f = (x: number) => (Number.isFinite(x) ? x.toFixed(1) : "-");

    // tabel di-downsample maksimal ~80 baris agar PDF ringkas
    const step = Math.max(1, Math.ceil(rows.length / 80));
    const sampled = rows.filter((_, i) => i % step === 0);
    const bodyRows = sampled
      .map(
        (r) =>
          `<tr><td>${r.clock}</td><td>${r.t}</td><td>${r.art}</td><td>${r.ven}</td><td>${r.pwm ?? "-"}</td><td>${r.sp ?? "-"}</td><td>${r.rpm ?? "-"}</td><td>${r.flow ?? "-"}</td><td>${r.status}</td></tr>`,
      )
      .join("");

    const html = `<!DOCTYPE html><html lang="id"><head><meta charset="utf-8">
<title>Laporan Hemodinamik - ${nama}</title>
<style>
  *{font-family:Arial,Helvetica,sans-serif;color:#0f172a}
  body{margin:24px;font-size:12px}
  h1{font-size:18px;color:#1e3a8a;margin:0 0 2px}
  .sub{color:#2563eb;margin:0 0 16px;font-size:12px}
  .grid{display:grid;grid-template-columns:1fr 1fr;gap:4px 24px;margin-bottom:14px}
  .grid div{padding:3px 0;border-bottom:1px solid #e2e8f0}
  .lbl{color:#64748b}
  table{border-collapse:collapse;width:100%;margin-top:8px}
  th,td{border:1px solid #cbd5e1;padding:3px 6px;text-align:center;font-size:10px}
  th{background:#eff6ff;color:#1e3a8a}
  .cards{display:flex;gap:10px;margin:10px 0}
  .card{flex:1;border:1px solid #cbd5e1;border-radius:6px;padding:8px}
  .card h3{margin:0 0 4px;font-size:11px;color:#1e3a8a}
  .foot{margin-top:16px;color:#94a3b8;font-size:10px}
  @media print{body{margin:12mm}}
</style></head><body>
  <h1>Laporan Monitor Hemodinamik</h1>
  <p class="sub">Hemodialysis Monitoring — dicetak ${tgl}</p>
  <div class="grid">
    <div><span class="lbl">Nama Pasien:</span> <b>${nama}</b></div>
    <div><span class="lbl">Usia:</span> <b>${usia} th</b></div>
    <div><span class="lbl">Waktu mulai:</span> ${m.sessionStart}</div>
    <div><span class="lbl">Durasi diset:</span> ${m.durationMin} menit</div>
    <div><span class="lbl">Jumlah data:</span> ${s.n} baris</div>
    <div><span class="lbl">Kejadian alarm:</span> ${s.alarms}</div>
    <div style="grid-column:1/-1"><span class="lbl">Kendali pompa:</span> ${m.pumpCtl ?? "Manual PWM 255"}</div>
  </div>
  <div class="cards">
    <div class="card"><h3>Tekanan Arteri (mmHg)</h3>min ${f(s.art.min)} · rata ${f(s.art.avg)} · maks ${f(s.art.max)}</div>
    <div class="card"><h3>Tekanan Vena (mmHg)</h3>min ${f(s.ven.min)} · rata ${f(s.ven.avg)} · maks ${f(s.ven.max)}</div>
    <div class="card"><h3>Pompa</h3>${rows.some((r) => r.rpm != null) ? `RPM rata ${f(s.rpm.avg)} · Flow rata ${f(s.flow.avg)} mL/min` : rows.some((r) => r.flow != null) ? `Flow perkiraan rata ${f(s.flow.avg)} mL/min (dari tekanan arteri, bukan sensor aliran)` : "RPM dan laju alir tidak diukur"}</div>
  </div>
  <table>
    <thead><tr><th>Jam</th><th>Detik</th><th>Arteri</th><th>Vena</th><th>PWM</th><th>Setpoint</th><th>RPM</th><th>Flow</th><th>Status</th></tr></thead>
    <tbody>${bodyRows}</tbody>
  </table>
  <p class="foot">Menampilkan ${sampled.length} dari ${rows.length} sampel (disampling). Ambang Arteri alarm &lt; ${m.artAlarm} mmHg · Vena alarm &gt; ${m.venAlarm} mmHg.</p>
</body></html>`;

    const w = window.open("", "_blank");
    if (!w) return false;
    w.document.open();
    w.document.write(html);
    w.document.close();
    // beri waktu render lalu panggil dialog cetak (user pilih "Save as PDF")
    w.onload = () => {
      w.focus();
      w.print();
    };
    return true;
  }

  const value: SessionContextValue = {
    patientName,
    setPatientName,
    patientAge,
    setPatientAge,
    resultsRef,
    metaRef,
    dataVersion,
    bumpData,
    clearData,
    exportCSV,
    exportPDF,
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
