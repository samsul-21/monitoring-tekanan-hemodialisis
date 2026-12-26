import { useState, useEffect } from "react";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "./components/ui/card";
import { Button } from "./components/ui/button";
import { Badge } from "./components/ui/badge";
import { Progress } from "./components/ui/progress";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "./components/ui/table";
import { Separator } from "./components/ui/separator";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "./components/ui/select";
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "./components/ui/tabs";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "./components/ui/dialog";
import { Input } from "./components/ui/input";
import { Label } from "./components/ui/label";
import { Textarea } from "./components/ui/textarea";
import { HemodialysisMonitor } from "./components/HemodialysisMonitor";
import { EspControls } from "./components/EspControls";
import { useEsp } from "./lib/espContext";
import { FLOW_EST_RANGE } from "./lib/espSerial";
import { useSession } from "./lib/sessionContext";
import {
  Heart,
  Activity,
  AlertTriangle,
  Stethoscope,
  Waves,
  Gauge,
  User,
  Phone,
  Clock,
  CheckCircle,
  Users,
  ChevronDown,
  Plus,
  Edit,
  Calendar,
  FileText,
  Download,
  UserPlus,
  History,
  TrendingUp,
} from "lucide-react";
import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
} from "recharts";

const patients = [
  {
    id: "P-2024-001",
    name: "Sarah Johnson",
    age: 45,
    status: "active",
    flowRate: 470,
    pressure: 85,
    progress: 65,
    timeRemaining: "2h 36m",
    duration: "4 hours",
    flowRateTarget: "450-500 mL/min",
    ultrafiltration: "2.5L",
    emergencyContact: "Dr. Michael Smith",
    emergencyPhone: "(555) 123-4567",
    dialysisCount: 142,
    lastDialysisDate: "2024-01-20",
    riskLevel: "medium",
    healthHistory: [
      {
        condition: "Hypertension",
        notes: "Well controlled with medication",
        dateDiagnosed: "2020-03-15",
        severity: "moderate",
      },
      {
        condition: "Diabetes Type 2",
        notes: "Insulin dependent, HbA1c 7.2%",
        dateDiagnosed: "2018-07-22",
        severity: "high",
      },
      {
        condition: "Chronic Kidney Disease",
        notes: "Stage 5, on dialysis 3x/week",
        dateDiagnosed: "2022-01-10",
        severity: "high",
      },
    ],
    dialysisHistory: [
      {
        date: "2024-01-20",
        duration: "4h",
        flowRate: 465,
        complications: "None",
      },
      {
        date: "2024-01-18",
        duration: "4h",
        flowRate: 470,
        complications: "Mild hypotension",
      },
      {
        date: "2024-01-16",
        duration: "4h",
        flowRate: 455,
        complications: "None",
      },
    ],
    flowRateData: [
      { time: "10:00", rate: 450 },
      { time: "10:05", rate: 475 },
      { time: "10:10", rate: 460 },
      { time: "10:15", rate: 480 },
      { time: "10:20", rate: 470 },
      { time: "10:25", rate: 465 },
      { time: "10:30", rate: 455 },
    ],
  },
  {
    id: "P-2024-002",
    name: "Robert Chen",
    age: 62,
    status: "active",
    flowRate: 425,
    pressure: 78,
    progress: 45,
    timeRemaining: "3h 15m",
    duration: "4.5 hours",
    flowRateTarget: "400-450 mL/min",
    ultrafiltration: "3.0L",
    emergencyContact: "Dr. Lisa Wang",
    emergencyPhone: "(555) 987-6543",
    dialysisCount: 89,
    lastDialysisDate: "2024-01-20",
    riskLevel: "high",
    healthHistory: [
      {
        condition: "Heart Attack",
        notes:
          "MI in 2021, stable on dual antiplatelet therapy",
        dateDiagnosed: "2021-09-12",
        severity: "high",
      },
      {
        condition: "Hypertension",
        notes: "Multiple medications, target <130/80",
        dateDiagnosed: "2019-05-03",
        severity: "high",
      },
      {
        condition: "Chronic Kidney Disease",
        notes: "Stage 5, dialysis 3x/week",
        dateDiagnosed: "2023-02-15",
        severity: "high",
      },
      {
        condition: "Atrial Fibrillation",
        notes: "On warfarin, INR target 2-3",
        dateDiagnosed: "2022-11-08",
        severity: "moderate",
      },
    ],
    dialysisHistory: [
      {
        date: "2024-01-20",
        duration: "4.5h",
        flowRate: 420,
        complications: "None",
      },
      {
        date: "2024-01-18",
        duration: "4.5h",
        flowRate: 425,
        complications: "None",
      },
      {
        date: "2024-01-16",
        duration: "4.5h",
        flowRate: 415,
        complications: "Cramping",
      },
    ],
    flowRateData: [
      { time: "10:00", rate: 420 },
      { time: "10:05", rate: 435 },
      { time: "10:10", rate: 425 },
      { time: "10:15", rate: 440 },
      { time: "10:20", rate: 430 },
      { time: "10:25", rate: 425 },
      { time: "10:30", rate: 428 },
    ],
  },
  {
    id: "P-2024-003",
    name: "Maria Rodriguez",
    age: 38,
    status: "active",
    flowRate: 485,
    pressure: 92,
    progress: 80,
    timeRemaining: "1h 12m",
    duration: "3.5 hours",
    flowRateTarget: "475-525 mL/min",
    ultrafiltration: "2.2L",
    emergencyContact: "Dr. James Wilson",
    emergencyPhone: "(555) 456-7890",
    dialysisCount: 67,
    lastDialysisDate: "2024-01-20",
    riskLevel: "low",
    healthHistory: [
      {
        condition: "Chronic Kidney Disease",
        notes: "Stage 5, good compliance",
        dateDiagnosed: "2023-08-20",
        severity: "high",
      },
      {
        condition: "Anemia",
        notes: "Iron deficiency, on supplements",
        dateDiagnosed: "2023-09-15",
        severity: "moderate",
      },
    ],
    dialysisHistory: [
      {
        date: "2024-01-20",
        duration: "3.5h",
        flowRate: 485,
        complications: "None",
      },
      {
        date: "2024-01-18",
        duration: "3.5h",
        flowRate: 480,
        complications: "None",
      },
      {
        date: "2024-01-16",
        duration: "3.5h",
        flowRate: 490,
        complications: "None",
      },
    ],
    flowRateData: [
      { time: "10:00", rate: 480 },
      { time: "10:05", rate: 490 },
      { time: "10:10", rate: 485 },
      { time: "10:15", rate: 495 },
      { time: "10:20", rate: 488 },
      { time: "10:25", rate: 485 },
      { time: "10:30", rate: 487 },
    ],
  },
  {
    id: "P-2024-004",
    name: "David Thompson",
    age: 55,
    status: "completed",
    flowRate: 0,
    pressure: 0,
    progress: 100,
    timeRemaining: "Completed",
    duration: "4 hours",
    flowRateTarget: "420-470 mL/min",
    ultrafiltration: "2.8L",
    emergencyContact: "Dr. Sarah Kim",
    emergencyPhone: "(555) 321-0987",
    dialysisCount: 156,
    lastDialysisDate: "2024-01-20",
    riskLevel: "medium",
    healthHistory: [
      {
        condition: "Chronic Kidney Disease",
        notes: "Stage 5, long-term dialysis patient",
        dateDiagnosed: "2019-04-12",
        severity: "high",
      },
      {
        condition: "Hypertension",
        notes: "Well controlled",
        dateDiagnosed: "2017-08-30",
        severity: "moderate",
      },
      {
        condition: "Peripheral Artery Disease",
        notes: "Mild symptoms, managed conservatively",
        dateDiagnosed: "2023-05-18",
        severity: "moderate",
      },
    ],
    dialysisHistory: [
      {
        date: "2024-01-20",
        duration: "4h",
        flowRate: 445,
        complications: "None",
      },
      {
        date: "2024-01-18",
        duration: "4h",
        flowRate: 450,
        complications: "None",
      },
      {
        date: "2024-01-16",
        duration: "4h",
        flowRate: 440,
        complications: "None",
      },
    ],
    flowRateData: [
      { time: "09:00", rate: 430 },
      { time: "09:30", rate: 445 },
      { time: "10:00", rate: 440 },
      { time: "10:30", rate: 450 },
      { time: "11:00", rate: 445 },
      { time: "11:30", rate: 440 },
      { time: "12:00", rate: 0 },
    ],
  },
];

const pressureData = [
  { name: "Current", value: 85, color: "#3b82f6" },
  { name: "Remaining", value: 15, color: "#e5e7eb" },
];

export default function App() {
  const esp = useEsp(); // koneksi ESP bersama (lihat espContext)
  const session = useSession(); // biodata & hasil sesi bersama (lihat sessionContext)
  const [, setTick] = useState(0); // ticker 1s untuk menyegarkan nilai live
  useEffect(() => {
    const id = setInterval(() => setTick((t) => t + 1), 1000);
    return () => clearInterval(id);
  }, []);
  const [isMonitoring, setIsMonitoring] = useState(true);
  const [selectedPatientId, setSelectedPatientId] =
    useState("P-2024-001");
  const [activeTab, setActiveTab] = useState("hemodialysis");
  const [
    selectedPatientForDetails,
    setSelectedPatientForDetails,
  ] = useState(null);
  const [isAddPatientOpen, setIsAddPatientOpen] =
    useState(false);
  const [newPatient, setNewPatient] = useState({
    name: "",
    age: "",
    emergencyContact: "",
    emergencyPhone: "",
    condition: "",
    notes: "",
  });

  const selectedPatient =
    patients.find((p) => p.id === selectedPatientId) ||
    patients[0];
  const activePatients = patients.filter(
    (p) => p.status === "active",
  );
  const completedPatients = patients.filter(
    (p) => p.status === "completed",
  );

  useEffect(() => {
    const interval = setInterval(() => {
      if (isMonitoring) {
        // Simulate real-time updates for active patients
        patients.forEach((patient) => {
          if (patient.status === "active") {
            patient.flowRate += (Math.random() - 0.5) * 10;
            patient.pressure = Math.max(
              70,
              Math.min(
                100,
                patient.pressure + (Math.random() - 0.5) * 5,
              ),
            );
          }
        });
      }
    }, 3000);

    return () => clearInterval(interval);
  }, [isMonitoring]);

  const getRiskColor = (riskLevel: string) => {
    switch (riskLevel) {
      case "high":
        return "text-red-600 bg-red-50 border-red-200";
      case "medium":
        return "text-yellow-600 bg-yellow-50 border-yellow-200";
      case "low":
        return "text-green-600 bg-green-50 border-green-200";
      default:
        return "text-gray-600 bg-gray-50 border-gray-200";
    }
  };

  const getRiskIcon = (riskLevel: string) => {
    switch (riskLevel) {
      case "high":
        return <AlertTriangle className="w-3 h-3" />;
      case "medium":
        return <Clock className="w-3 h-3" />;
      case "low":
        return <CheckCircle className="w-3 h-3" />;
      default:
        return null;
    }
  };

  const handleAddPatient = () => {
    const patientId = `P-2024-${String(patients.length + 1).padStart(3, "0")}`;
    const patient = {
      id: patientId,
      name: newPatient.name,
      age: parseInt(newPatient.age),
      status: "active",
      flowRate: 0,
      pressure: 0,
      progress: 0,
      timeRemaining: "Not started",
      duration: "4 hours",
      flowRateTarget: "450-500 mL/min",
      ultrafiltration: "2.5L",
      emergencyContact: newPatient.emergencyContact,
      emergencyPhone: newPatient.emergencyPhone,
      dialysisCount: 0,
      lastDialysisDate: null,
      riskLevel: "low",
      healthHistory: newPatient.condition
        ? [
            {
              condition: newPatient.condition,
              notes: newPatient.notes,
              dateDiagnosed: new Date()
                .toISOString()
                .split("T")[0],
              severity: "moderate",
            },
          ]
        : [],
      dialysisHistory: [],
      flowRateData: [],
    };

    patients.push(patient);
    setNewPatient({
      name: "",
      age: "",
      emergencyContact: "",
      emergencyPhone: "",
      condition: "",
      notes: "",
    });
    setIsAddPatientOpen(false);
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-blue-50 to-cyan-50 p-4">
      {/* Header */}
      <header className="mb-6">
        <div className="flex items-center justify-between bg-white rounded-lg shadow-sm p-4 border border-blue-100">
          <div className="flex items-center space-x-3">
            <div className="p-2 bg-blue-500 rounded-full">
              <Stethoscope className="w-6 h-6 text-white" />
            </div>
            <div>
              <h1 className="text-xl font-semibold text-blue-900">
                Hemodynamic Monitor
              </h1>
              <p className="text-sm text-blue-600">
                Real-time Patient Monitoring Dashboard
              </p>
            </div>
          </div>
          {/* Kontrol koneksi ESP (satu-satunya, dipakai kedua tab) */}
          <EspControls />
        </div>
      </header>

      {/* Patient Selection and Tabs */}
      <div className="mb-6">
        <Tabs
          value={activeTab}
          onValueChange={setActiveTab}
          className="w-full"
        >
          <div className="flex items-center justify-between mb-4">
            <TabsList className="grid w-fit grid-cols-2">
              <TabsTrigger value="hemodialysis">
                Hemodialysis Monitor
              </TabsTrigger>
              <TabsTrigger value="monitoring">
                Patient Monitoring
              </TabsTrigger>
            </TabsList>

            {activeTab === "monitoring" && (
              <div className="flex items-center space-x-2">
                <label className="text-sm text-blue-700">Pasien:</label>
                <Badge
                  variant="outline"
                  className="text-blue-700 border-blue-300 text-sm h-8 px-3"
                >
                  {session.patientName.trim()
                    ? `${session.patientName}${
                        session.patientAge.trim() ? " · " + session.patientAge + " th" : ""
                      }`
                    : "— isi biodata di tab Hemodialysis Monitor —"}
                </Badge>
              </div>
            )}
          </div>

          {/* forceMount: pemantauan, alarm & rekaman tetap hidup saat tab lain dibuka */}
          <TabsContent
            value="hemodialysis"
            forceMount
            className="space-y-4 data-[state=inactive]:hidden"
          >
            <HemodialysisMonitor />
          </TabsContent>

          <TabsContent value="monitoring" className="space-y-4">
            <div className="grid grid-cols-12 gap-4">
              {/* Main Dashboard Cards */}
              <div className="col-span-12 lg:col-span-8">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-4">
                  {/* Dialysis Flow Rate */}
                  <Card className="border-blue-100 shadow-sm">
                    <CardHeader className="pb-2">
                      <CardTitle className="flex items-center text-sm text-blue-700">
                        <Waves className="w-4 h-4 mr-2" />
                        Flow Rate
                      </CardTitle>
                    </CardHeader>
                    <CardContent>
                      {(() => {
                        const live = esp.sampleRef.current;
                        const rows = session.resultsRef.current;
                        const last = rows.length ? rows[rows.length - 1] : null;
                        const src = live ?? last;
                        const flow =
                          src?.flow != null && Number.isFinite(src.flow) ? Math.round(src.flow) : null;
                        const chart = rows.slice(-40).map((r, i) => ({ i, rate: r.flow }));
                        return (
                          <>
                            <div className="text-2xl font-semibold text-blue-900 mb-2">
                              {flow ?? "—"}
                              <span className="text-sm font-normal text-gray-400"> mL/min</span>
                            </div>
                            <div className="h-20">
                              <ResponsiveContainer width="100%" height="100%">
                                <LineChart data={chart}>
                                  <XAxis dataKey="i" hide />
                                  <YAxis hide domain={["dataMin", "dataMax"]} />
                                  <Line
                                    type="monotone"
                                    dataKey="rate"
                                    stroke="#3b82f6"
                                    strokeWidth={2}
                                    dot={false}
                                    isAnimationActive={false}
                                  />
                                </LineChart>
                              </ResponsiveContainer>
                            </div>
                            <p className="text-xs text-gray-500 mt-1">
                              {flow == null ? (live ? "Belum ada perkiraan (pompa/tekanan belum terbaca)" : "—") : flow > 0 && (flow < FLOW_EST_RANGE.min || flow > FLOW_EST_RANGE.max) ? `Perkiraan dari tekanan arteri — di luar rentang uji (${FLOW_EST_RANGE.min}–${FLOW_EST_RANGE.max} mL/min)` : "Perkiraan dari tekanan arteri (Q = |P| / 0,287, hasil uji laju alir), bukan sensor aliran"}
                            </p>
                          </>
                        );
                      })()}
                    </CardContent>
                  </Card>

                  {/* Tekanan Arteri & Vena (live, sesuai Hemodialysis Monitor) */}
                  <Card className="border-blue-100 shadow-sm">
                    <CardHeader className="pb-2">
                      <CardTitle className="flex items-center text-sm text-blue-700">
                        <Gauge className="w-4 h-4 mr-2" />
                        Tekanan (Arteri & Vena)
                      </CardTitle>
                    </CardHeader>
                    <CardContent>
                      {(() => {
                        const live = esp.sampleRef.current;
                        const rows = session.resultsRef.current;
                        const last = rows.length ? rows[rows.length - 1] : null;
                        const src = live ?? last;
                        const art =
                          src && Number.isFinite(src.art) ? Math.round(src.art) : null;
                        const ven =
                          src && Number.isFinite(src.ven) ? Math.round(src.ven) : null;
                        return (
                          <div className="space-y-3">
                            <div className="flex items-baseline justify-between">
                              <span className="text-sm text-gray-500">Arteri</span>
                              <span className="text-2xl font-semibold text-blue-900">
                                {art ?? "—"}
                                <span className="text-sm font-normal text-gray-400"> mmHg</span>
                              </span>
                            </div>
                            <div className="flex items-baseline justify-between">
                              <span className="text-sm text-gray-500">Vena</span>
                              <span className="text-2xl font-semibold text-blue-900">
                                {ven ?? "—"}
                                <span className="text-sm font-normal text-gray-400"> mmHg</span>
                              </span>
                            </div>
                            <p className="text-xs text-gray-500 pt-1">
                              Arteri normal {session.metaRef.current.artNormMax}…{session.metaRef.current.artNormMin} · Vena normal +{session.metaRef.current.venNormMin}…+{session.metaRef.current.venNormMax} mmHg
                            </p>
                          </div>
                        );
                      })()}
                    </CardContent>
                  </Card>

                </div>

                {/* Hasil sesi hari ini + Ekspor (biodata & data dari tab Hemodialysis Monitor) */}
                <Card className="border-blue-100 shadow-sm mb-4">
                  <CardHeader>
                    <CardTitle className="flex items-center justify-between text-blue-700">
                      <div className="flex items-center">
                        <FileText className="w-5 h-5 mr-2" />
                        Hasil Sesi Hari Ini
                      </div>
                      <Badge
                        variant="outline"
                        className="text-xs text-blue-600 border-blue-200"
                      >
                        {session.resultsRef.current.length} data
                      </Badge>
                    </CardTitle>
                  </CardHeader>
                  <CardContent>
                    {(() => {
                      const rows = session.resultsRef.current;
                      const has = rows.length > 0;
                      const stat = (k: "art" | "ven") => {
                        const a = rows.map((r) => r[k]);
                        return a.length
                          ? { min: Math.min(...a), max: Math.max(...a), avg: a.reduce((x, y) => x + y, 0) / a.length }
                          : { min: 0, max: 0, avg: 0 };
                      };
                      const art = stat("art");
                      const ven = stat("ven");
                      const f = (x: number) => (Number.isFinite(x) ? x.toFixed(1) : "-");
                      return (
                        <>
                          <div className="grid grid-cols-2 lg:grid-cols-3 gap-3 mb-4 text-sm">
                            <div>
                              <p className="text-gray-500">Nama Pasien</p>
                              <p className="font-medium text-blue-900">{session.patientName.trim() || "—"}</p>
                            </div>
                            <div>
                              <p className="text-gray-500">Usia</p>
                              <p className="font-medium text-blue-900">{session.patientAge.trim() ? session.patientAge + " th" : "—"}</p>
                            </div>
                            <div>
                              <p className="text-gray-500">Waktu Mulai</p>
                              <p className="font-medium text-blue-900">{has ? session.metaRef.current.sessionStart : "—"}</p>
                            </div>
                            <div>
                              <p className="text-gray-500">Arteri (mmHg)</p>
                              <p className="font-medium text-blue-900">{has ? `${f(art.min)} … ${f(art.max)} · rata ${f(art.avg)}` : "—"}</p>
                            </div>
                            <div>
                              <p className="text-gray-500">Vena (mmHg)</p>
                              <p className="font-medium text-blue-900">{has ? `${f(ven.min)} … ${f(ven.max)} · rata ${f(ven.avg)}` : "—"}</p>
                            </div>
                            <div>
                              <p className="text-gray-500">Jumlah Data</p>
                              <p className="font-medium text-blue-900">{rows.length} baris</p>
                            </div>
                          </div>
                          {!has && (
                            <p className="mb-3 text-xs text-amber-600">
                              Belum ada hasil. Isi biodata & jalankan sesi di tab Hemodialysis Monitor dulu.
                            </p>
                          )}
                          <div className="flex gap-3">
                            <Button
                              disabled={!has}
                              onClick={() => session.exportCSV()}
                              variant="outline"
                              className="border-blue-200 text-blue-600 hover:bg-blue-50"
                            >
                              <Download className="w-4 h-4 mr-2" />
                              Ekspor CSV
                            </Button>
                            <Button
                              disabled={!has}
                              onClick={() => session.exportPDF()}
                              className="bg-blue-600 hover:bg-blue-700 text-white"
                            >
                              <FileText className="w-4 h-4 mr-2" />
                              Ekspor PDF
                            </Button>
                          </div>
                        </>
                      );
                    })()}
                  </CardContent>
                </Card>

              </div>

              {/* Right Sidebar */}
              <div className="col-span-12 lg:col-span-4 space-y-4">
                {/* Status Sistem (real-time dari ESP & sesi — pengganti mock Notifications) */}
                <Card className="border-blue-100 shadow-sm">
                  <CardHeader>
                    <CardTitle className="flex items-center text-blue-700">
                      <Activity className="w-5 h-5 mr-2" />
                      Status Sistem
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-3 text-sm">
                    {(() => {
                      const live = esp.connected ? esp.sampleRef.current : null;
                      const rows = session.resultsRef.current;
                      const num = (x: number | undefined, unit: string) =>
                        x != null && Number.isFinite(x)
                          ? unit
                            ? `${Math.round(x)} ${unit}`
                            : String(Math.round(x))
                          : "—";
                      return (
                        <>
                          {/* Koneksi MCU */}
                          <div className="flex items-center justify-between rounded-lg bg-blue-50 p-2">
                            <span className="text-gray-600">Koneksi MCU</span>
                            <span
                              className={`flex items-center font-medium ${
                                esp.connected ? "text-emerald-600" : "text-gray-400"
                              }`}
                            >
                              <span
                                className={`w-2 h-2 rounded-full mr-1.5 ${
                                  esp.connected ? "bg-emerald-500 animate-pulse" : "bg-gray-300"
                                }`}
                              />
                              {esp.connected ? "Terhubung" : "Terputus"}
                            </span>
                          </div>

                          {/* Aliran data sensor */}
                          <div className="flex items-center justify-between rounded-lg bg-blue-50 p-2">
                            <span className="text-gray-600">Data sensor</span>
                            <span className={`font-medium ${live ? "text-emerald-600" : "text-gray-400"}`}>
                              {live ? "Masuk" : "Tidak ada"}
                            </span>
                          </div>

                          {/* Kondisi pipa */}
                          <div
                            className={`flex items-center justify-between rounded-lg p-2 ${
                              live?.block ? "bg-red-50 border border-red-200" : "bg-blue-50"
                            }`}
                          >
                            <span className="text-gray-600">Kondisi pipa</span>
                            <span
                              className={`flex items-center font-medium ${
                                live?.block ? "text-red-600" : live ? "text-emerald-600" : "text-gray-400"
                              }`}
                            >
                              {live?.block ? (
                                <AlertTriangle className="w-4 h-4 mr-1" />
                              ) : (
                                <CheckCircle className="w-4 h-4 mr-1" />
                              )}
                              {live ? (live.block ? "TERSUMBAT" : "Normal") : "—"}
                            </span>
                          </div>

                          {/* Snapshot nilai live */}
                          <div className="grid grid-cols-2 gap-2 pt-1">
                            <div className="rounded-lg bg-gray-50 p-2">
                              <p className="text-xs text-gray-500">Arteri</p>
                              <p className="font-semibold text-blue-900">{num(live?.art, "mmHg")}</p>
                            </div>
                            <div className="rounded-lg bg-gray-50 p-2">
                              <p className="text-xs text-gray-500">Vena</p>
                              <p className="font-semibold text-blue-900">{num(live?.ven, "mmHg")}</p>
                            </div>
                            <div className="rounded-lg bg-gray-50 p-2">
                              <p className="text-xs text-gray-500">RPM</p>
                              <p className="font-semibold text-blue-900">{num(live?.rpm, "")}</p>
                            </div>
                            <div className="rounded-lg bg-gray-50 p-2">
                              <p className="text-xs text-gray-500">Flow (perkiraan)</p>
                              <p className="font-semibold text-blue-900">{num(live?.flow, "mL/min")}</p>
                            </div>
                          </div>

                          {/* Ringkas sesi */}
                          <div className="flex items-center justify-between border-t border-dashed border-gray-200 pt-2 text-xs text-gray-500">
                            <span>
                              Data sesi: <b className="text-blue-900">{rows.length}</b> baris
                            </span>
                            <span>Mulai: {rows.length ? session.metaRef.current.sessionStart : "—"}</span>
                          </div>
                        </>
                      );
                    })()}
                  </CardContent>
                </Card>

              </div>
            </div>
          </TabsContent>
        </Tabs>
      </div>
    </div>
  );
}