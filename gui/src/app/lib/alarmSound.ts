/* ──────────────────────────────────────────────────────────────
   alarmSound.ts — Alarm suara di browser (Web Audio API).

   Tidak butuh file audio; nada dibangkitkan oscillator.
   start() membunyikan beep berulang sampai stop() dipanggil.
   Panggil start()/stop() dari dalam event klik/alarm (kebijakan
   autoplay browser mengizinkan audio setelah ada interaksi user).
   ────────────────────────────────────────────────────────────── */

let ctx: AudioContext | null = null;
let timer: number | null = null;

function ensureCtx(): AudioContext {
  if (!ctx) {
    const AC =
      (window as unknown as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext })
        .AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    ctx = new AC!();
  }
  if (ctx.state === "suspended") void ctx.resume();
  return ctx;
}

/** Satu beep pendek. freq Hz, durasi ms. */
export function beep(freq = 880, durMs = 180, volume = 0.25): void {
  try {
    const ac = ensureCtx();
    const osc = ac.createOscillator();
    const gain = ac.createGain();
    osc.type = "square";
    osc.frequency.value = freq;
    gain.gain.value = volume;
    osc.connect(gain).connect(ac.destination);
    const t0 = ac.currentTime;
    osc.start(t0);
    // amplop singkat biar tidak "klik"
    gain.gain.setValueAtTime(volume, t0);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + durMs / 1000);
    osc.stop(t0 + durMs / 1000);
  } catch {
    /* audio tidak tersedia → abaikan */
  }
}

/** Mulai alarm berulang (dua nada bergantian, mirip alarm medis). */
export function startAlarm(): void {
  if (timer !== null) return; // sudah berbunyi
  let hi = true;
  const tick = () => {
    beep(hi ? 988 : 740, 220, 0.3);
    hi = !hi;
  };
  tick();
  timer = window.setInterval(tick, 500);
}

/** Hentikan alarm berulang. */
export function stopAlarm(): void {
  if (timer !== null) {
    clearInterval(timer);
    timer = null;
  }
}
