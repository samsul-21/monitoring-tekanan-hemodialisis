/* ──────────────────────────────────────────────────────────────
   steadyInterval.ts — setInterval yang tetap tepat waktu.

   Browser memperlambat timer halaman yang tidak terlihat (tab lain /
   jendela di-minimize) sampai 1x per menit. Untuk pemantauan tekanan
   dan sinyal "masih hidup" ke ESP itu berbahaya, jadi detaknya diambil
   dari Web Worker yang tidak ikut diperlambat.
   Mengembalikan fungsi untuk menghentikan interval.
   ────────────────────────────────────────────────────────────── */

export function steadyInterval(fn: () => void, ms: number): () => void {
  try {
    const url = URL.createObjectURL(
      new Blob([`setInterval(() => postMessage(0), ${ms});`], { type: "text/javascript" }),
    );
    const worker = new Worker(url);
    worker.onmessage = fn;
    return () => {
      worker.terminate();
      URL.revokeObjectURL(url);
    };
  } catch {
    const id = window.setInterval(fn, ms); // cadangan bila Worker tidak tersedia
    return () => window.clearInterval(id);
  }
}
