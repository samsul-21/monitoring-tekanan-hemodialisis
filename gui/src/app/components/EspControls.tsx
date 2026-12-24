/* Kontrol koneksi ESP (status MCU, USB/WiFi, hubungkan/putuskan, jam).
   Dipakai di header atas app — sama untuk kedua tab (koneksi dari espContext).
   USB  = Web Serial (Chrome/Edge desktop, halaman HTTPS/localhost).
   WiFi = WebSocket ke ESP (halaman http://, mis. dibuka dari ESP sendiri). */

import { useEffect, useState } from "react";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "./ui/popover";
import { Cpu, Unplug, Usb, Activity, Clock, Wifi, Settings2 } from "lucide-react";
import { useEsp } from "../lib/espContext";
import { ESP_HOTSPOT_IP, ESP_HOTSPOT_SSID, ESP_MDNS_HOST } from "../lib/espWs";

function nowTime() {
  return new Date().toLocaleTimeString("id-ID", { hour12: false });
}

function WifiPanel() {
  const esp = useEsp();
  const { connected, net, wifiAllowed, servedFromEsp, transport } = esp;
  const [host, setHost] = useState(esp.wifiHost);
  const [ssid, setSsid] = useState("");
  const [pass, setPass] = useState("");
  const [apPass, setApPass] = useState("");
  const [info, setInfo] = useState<string | null>(null);

  const viaWifi = transport === "wifi";
  const modeText = !net
    ? "belum ada data"
    : net.mode === "sta"
      ? `ikut WiFi "${net.ssid}"`
      : net.mode === "ap"
        ? `hotspot sendiri "${net.ssid}"`
        : `mencoba WiFi "${net.ssid}"…`;

  return (
    <div className="space-y-3 text-xs">
      <div>
        <div className="font-semibold text-gray-700 mb-1">Status WiFi ESP</div>
        {connected ? (
          <div className="space-y-0.5 text-gray-600">
            <div>Mode: {modeText}</div>
            {net && net.mode !== "connecting" && (
              <div>
                Alamat:{" "}
                <span className="font-mono">
                  http://{net.ip}
                </span>{" "}
                atau <span className="font-mono">http://{net.host}</span>
              </div>
            )}
            {net?.mode === "sta" && <div>Sinyal: {net.rssi} dBm</div>}
            {net && <div>Klien WiFi tersambung: {net.clients}</div>}
          </div>
        ) : (
          <div className="text-gray-500">Hubungkan ESP (USB atau WiFi) untuk melihat status.</div>
        )}
      </div>

      {!wifiAllowed ? (
        <div className="rounded-md bg-amber-50 border border-amber-200 p-2 text-amber-800">
          Halaman ini dibuka lewat HTTPS, jadi browser tidak mengizinkan koneksi WiFi ke ESP.
          Untuk WiFi: sambungkan laptop/HP ke WiFi ESP (hotspot <b>{ESP_HOTSPOT_SSID}</b> atau
          WiFi yang sama), lalu buka{" "}
          <a className="underline font-mono" href={`http://${ESP_MDNS_HOST}`}>
            http://{ESP_MDNS_HOST}
          </a>{" "}
          atau{" "}
          <a className="underline font-mono" href={`http://${ESP_HOTSPOT_IP}`}>
            http://{ESP_HOTSPOT_IP}
          </a>
          .
        </div>
      ) : (
        !servedFromEsp && (
          <div>
            <div className="font-semibold text-gray-700 mb-1">Alamat ESP untuk WiFi</div>
            <div className="flex gap-1">
              <Input
                value={host}
                onChange={(e) => setHost(e.target.value)}
                className="h-7 text-xs font-mono"
                placeholder={ESP_MDNS_HOST}
              />
              <Button
                size="sm"
                className="h-7 bg-sky-500 hover:bg-sky-600 text-white"
                disabled={esp.connecting}
                onClick={() => {
                  esp.setWifiHost(host);
                  void esp.connectWifi(host);
                }}
              >
                Sambung
              </Button>
            </div>
            <div className="text-gray-400 mt-1">
              Hotspot ESP: {ESP_HOTSPOT_IP} · lewat router: {ESP_MDNS_HOST} atau IP dari router
            </div>
          </div>
        )
      )}

      <div className="border-t pt-2">
        <div className="font-semibold text-gray-700 mb-1">Hubungkan ESP ke WiFi router</div>
        <div className="space-y-1">
          <Input
            value={ssid}
            onChange={(e) => setSsid(e.target.value)}
            className="h-7 text-xs"
            placeholder="Nama WiFi (SSID)"
            disabled={!connected}
          />
          <Input
            value={pass}
            onChange={(e) => setPass(e.target.value)}
            className="h-7 text-xs"
            type="password"
            placeholder="Password WiFi"
            disabled={!connected}
          />
          <div className="flex gap-1">
            <Button
              size="sm"
              className="h-7 flex-1 bg-emerald-500 hover:bg-emerald-600 text-white"
              disabled={!connected || !ssid.trim()}
              onClick={() => {
                esp.setEspWifi(ssid.trim(), pass);
                setPass("");
                setInfo(
                  `ESP mencoba bergabung ke "${ssid.trim()}" (±10 dtk). Gagal → kembali ke hotspot ${ESP_HOTSPOT_SSID}.` +
                    (viaWifi ? " Koneksi WiFi GUI akan terputus; sambungkan perangkat ke jaringan yang sama." : ""),
                );
              }}
            >
              Simpan &amp; sambung
            </Button>
            <Button
              size="sm"
              variant="outline"
              className="h-7"
              disabled={!connected || !net?.saved}
              onClick={() => {
                esp.setEspWifi("", "");
                setInfo(`WiFi router dilupakan; ESP memakai hotspot ${ESP_HOTSPOT_SSID}.`);
              }}
            >
              Lupakan
            </Button>
          </div>
        </div>
      </div>

      <div className="border-t pt-2">
        <div className="font-semibold text-gray-700 mb-1">Password hotspot ESP</div>
        <div className="flex gap-1">
          <Input
            value={apPass}
            onChange={(e) => setApPass(e.target.value)}
            className="h-7 text-xs"
            type="password"
            placeholder="min. 8 karakter"
            disabled={!connected}
          />
          <Button
            size="sm"
            variant="outline"
            className="h-7"
            disabled={!connected || apPass.length < 8}
            onClick={() => {
              esp.setEspApPass(apPass);
              setApPass("");
              setInfo("Password hotspot diganti (tersimpan di ESP).");
            }}
          >
            Ganti
          </Button>
        </div>
      </div>

      {info && <div className="rounded-md bg-sky-50 border border-sky-200 p-2 text-sky-800">{info}</div>}
    </div>
  );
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
    supported,
    transport,
    net,
    wifiAllowed,
    servedFromEsp,
    wifiHost,
    connectWifi,
  } = useEsp();

  const [clock, setClock] = useState(nowTime());
  useEffect(() => {
    const id = setInterval(() => setClock(nowTime()), 1000);
    return () => clearInterval(id);
  }, []);

  const usbButtons = !supported ? null : ports.length > 0 ? (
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
        {connecting ? "Menyambung…" : "USB"}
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
      {connecting ? "Menyambung…" : "USB"}
    </Button>
  );

  const wifiButton = wifiAllowed ? (
    <Button
      size="sm"
      onClick={() => connectWifi()}
      disabled={connecting}
      className="h-7 bg-sky-500 hover:bg-sky-600 text-white"
      title={`Sambung lewat WiFi ke ${wifiHost}`}
    >
      <Wifi className="w-3.5 h-3.5 mr-1" />
      {connecting && servedFromEsp ? "Menyambung…" : "WiFi"}
    </Button>
  ) : null;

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
        {connected ? `MCU Terhubung · ${transport === "wifi" ? "WiFi" : "USB"}` : "MCU Terputus"}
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
      ) : (
        <>
          {usbButtons}
          {wifiButton}
        </>
      )}

      <Popover>
        <PopoverTrigger asChild>
          <Button
            size="sm"
            variant="outline"
            className="h-7 border-sky-200 text-sky-700 hover:bg-sky-50"
            title="Pengaturan WiFi ESP"
          >
            <Settings2 className="w-3.5 h-3.5 mr-1" />
            {connected && net
              ? net.mode === "sta"
                ? `WiFi ${net.ip}`
                : net.mode === "ap"
                  ? `Hotspot ${net.ip}`
                  : "WiFi…"
              : "WiFi"}
          </Button>
        </PopoverTrigger>
        <PopoverContent align="end" className="w-80">
          <WifiPanel />
        </PopoverContent>
      </Popover>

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
