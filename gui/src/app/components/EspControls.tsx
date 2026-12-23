/* Kontrol koneksi ESP (status MCU, dropdown port, hubungkan/putuskan, jam).
   Dipakai di header atas app — sama untuk kedua tab (koneksi dari espContext). */

import { useEffect, useState } from "react";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";
import { Cpu, Unplug, Usb, Activity, Clock } from "lucide-react";
import { useEsp } from "../lib/espContext";

function nowTime() {
  return new Date().toLocaleTimeString("id-ID", { hour12: false });
}

export function EspControls() {
  const {
    connected,
    connecting,
    ports,
    selectedPortIdx,
    setSelectedPortIdx,
    connect,
    connectNew,
    disconnect,
  } = useEsp();

  const [clock, setClock] = useState(nowTime());
  useEffect(() => {
    const id = setInterval(() => setClock(nowTime()), 1000);
    return () => clearInterval(id);
  }, []);

  return (
    <div className="flex items-center gap-2 flex-wrap justify-end">
      <Badge
        variant="outline"
        className={
          connected
            ? "text-emerald-600 border-emerald-200"
            : "text-gray-400 border-gray-200"
        }
      >
        <Cpu className="w-3 h-3 mr-1" />
        {connected ? "MCU Terhubung" : "MCU Terputus"}
        <span
          className={`w-1.5 h-1.5 rounded-full ml-1.5 ${
            connected ? "bg-emerald-500 animate-pulse" : "bg-gray-300"
          }`}
        />
      </Badge>

      {connected ? (
        <Button
          size="sm"
          variant="outline"
          onClick={() => disconnect()}
          className="h-7 border-red-200 text-red-600 hover:bg-red-50"
        >
          <Unplug className="w-3.5 h-3.5 mr-1" />
          Putuskan
        </Button>
      ) : ports.length > 0 ? (
        <div className="flex items-center gap-1">
          <select
            value={selectedPortIdx}
            onChange={(e) => setSelectedPortIdx(Number(e.target.value))}
            disabled={connecting}
            className="h-7 rounded-md border border-emerald-200 bg-white px-2 text-xs text-emerald-700 focus:outline-none focus:ring-1 focus:ring-emerald-400"
            title="Pilih port serial"
          >
            {ports.map((p, i) => (
              <option key={i} value={i}>
                {p.label}
              </option>
            ))}
          </select>
          <Button
            size="sm"
            onClick={() => connect()}
            disabled={connecting}
            className="h-7 bg-emerald-500 hover:bg-emerald-600 text-white"
          >
            <Usb className="w-3.5 h-3.5 mr-1" />
            {connecting ? "Menyambung…" : "Hubungkan"}
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={() => connectNew()}
            disabled={connecting}
            className="h-7 border-emerald-200 text-emerald-600 hover:bg-emerald-50"
            title="Tambah / pilih port lain (muncul dialog browser)"
          >
            ＋
          </Button>
        </div>
      ) : (
        <Button
          size="sm"
          onClick={() => connectNew()}
          disabled={connecting}
          className="h-7 bg-emerald-500 hover:bg-emerald-600 text-white"
        >
          <Usb className="w-3.5 h-3.5 mr-1" />
          {connecting ? "Menyambung…" : "Hubungkan ESP32"}
        </Button>
      )}

      <Badge variant="outline" className="text-blue-600 border-blue-200">
        <Activity className="w-3 h-3 mr-1" />
        24-bit · Median→EWMA
      </Badge>
      <Badge
        variant="outline"
        className="text-gray-500 border-gray-200 tabular-nums"
      >
        <Clock className="w-3 h-3 mr-1" />
        {clock}
      </Badge>
    </div>
  );
}
