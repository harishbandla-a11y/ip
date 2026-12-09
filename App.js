import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import RecoveryObjectives from "./RecoveryObjectives";

const initialJobs = [
  { id: "BK-1048", name: "Production Database", type: "Full Backup", source: "/srv/postgres/prod", destination: "s3://vault-prod/database", size: "128.4 GB", duration: "38m 12s", status: "Success", risk: 8, time: "Today, 09:42", storage: 74, failures: 0 },
  { id: "BK-1047", name: "Customer Files", type: "Incremental", source: "/srv/files/customers", destination: "s3://vault-prod/files", size: "42.8 GB", duration: "22m 05s", status: "Success", risk: 18, time: "Today, 08:15", storage: 61, failures: 0 },
  { id: "BK-1046", name: "Analytics Warehouse", type: "Differential", source: "/data/warehouse", destination: "nas-02:/backups", size: "86.1 GB", duration: "—", status: "Failed", risk: 92, time: "Today, 07:30", storage: 8, failures: 2, error: "Destination volume is nearly full" },
  { id: "BK-1045", name: "Application Config", type: "Incremental", source: "/etc/apps", destination: "s3://vault-prod/config", size: "2.3 GB", duration: "4m 41s", status: "Success", risk: 12, time: "Today, 06:00", storage: 82, failures: 0 },
  { id: "BK-1044", name: "Finance SQL", type: "Full Backup", source: "/srv/sql/finance", destination: "s3://vault-prod/finance", size: "214.7 GB", duration: "1h 12m", status: "Warning", risk: 64, time: "Yesterday, 23:00", storage: 28, failures: 1, error: "Network throughput below baseline" },
];
const initialLogs = [
  { id: "LOG-8821", job: "Production Database", time: "Today, 09:42:18", level: "INFO", message: "Backup completed. 128.4 GB written in 38m 12s." },
  { id: "LOG-8820", job: "Analytics Warehouse", time: "Today, 07:30:04", level: "ERROR", message: "Disk full: only 8% destination storage available." },
  { id: "LOG-8819", job: "Customer Files", time: "Today, 08:15:32", level: "INFO", message: "Incremental backup verified. 42.8 GB transferred." },
  { id: "LOG-8818", job: "Finance SQL", time: "Yesterday, 23:00:11", level: "WARN", message: "Transfer throughput 34% below the 30-day average." },
];
const initialPredictions = [
  { job: "Analytics Warehouse", risk: 92, category: "High", reason: "Low destination storage and 2 recent failures", time: "Today, 07:25" },
  { job: "Finance SQL", risk: 64, category: "Medium", reason: "Network performance is below baseline", time: "Yesterday, 22:55" },
  { job: "Customer Files", risk: 18, category: "Low", reason: "Healthy storage and consistent history", time: "Yesterday, 08:10" },
];
const initialRecommendations = [
  { title: "Increase destination capacity", description: "Analytics Warehouse destination is at 8% free space. Review archive retention and expand the NAS volume.", priority: "Critical", status: "Needs review" },
  { title: "Investigate transfer throughput", description: "Finance SQL has seen below-baseline network throughput in its latest run.", priority: "High", status: "Needs review" },
  { title: "Schedule a verification run", description: "Confirm the integrity of the latest Production Database snapshot.", priority: "Normal", status: "Approved" },
];
const navigation = [
  { group: "MONITOR", items: [["Overview", "grid"], ["System Monitoring", "monitor"], ["Backup Jobs", "harddrive"], ["Backup Logs", "file"], ["Failure Prediction", "activity"]] },
  { group: "INTELLIGENCE", items: [["Root Cause Analysis", "scan"], ["Recommendations", "spark"], ["Storage Forecast", "chart"]] },
  { group: "RECOVERY", items: [["Integrity Verification", "shield"], ["Recovery Testing", "rotate"], ["RPO & RTO Metrics", "clock"], ["Reports", "report"]] },
];
const storageKey = "backupguard-state-v1";

function Icon({ name, size = 18 }) {
  const paths = {
    grid: <><rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/></>,
    monitor: <><rect x="3" y="4" width="18" height="13" rx="2"/><path d="M8 21h8m-4-4v4"/></>,
    harddrive: <><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 14h18"/><path d="M7 17h.01M11 17h.01"/></>,
    edit: <><path d="m16 4 4 4L9 19l-5 1 1-5L16 4Z"/><path d="m14 6 4 4"/></>,
    trash: <><path d="M3 6h18M8 6V4h8v2m3 0-1 14H6L5 6"/><path d="M10 11v5m4-5v5"/></>,
    file: <><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6M8 13h8M8 17h8"/></>,
    activity: <><path d="M22 12h-4l-3 9L9 3l-3 9H2"/></>,
    scan: <><path d="M4 7V5a1 1 0 0 1 1-1h2M17 4h2a1 1 0 0 1 1 1v2M20 17v2a1 1 0 0 1-1 1h-2M7 20H5a1 1 0 0 1-1-1v-2"/><circle cx="12" cy="12" r="3"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2"/></>,
    spark: <><path d="m12 3 1.9 5.8L20 11l-6.1 2.2L12 19l-1.9-5.8L4 11l6.1-2.2L12 3Z"/><path d="m19 14 1.2 2.8L23 18l-2.8 1.2L19 22l-1.2-2.8L15 18l2.8-1.2L19 14Z"/></>,
    chart: <><path d="M3 3v18h18"/><path d="m19 9-5 5-4-4-5 6"/></>,
    shield: <><path d="M12 22s8-4 8-11V5l-8-3-8 3v6c0 7 8 11 8 11Z"/><path d="m9 12 2 2 4-4"/></>,
    rotate: <><path d="M3 12a9 9 0 0 1 15.4-6.4L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-15.4 6.4L3 16"/><path d="M3 21v-5h5"/></>,
    report: <><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6M8 13h8M8 17h5"/></>,
    search: <><circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/></>,
    bell: <><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9"/><path d="M10 21h4"/></>,
    plus: <><path d="M12 5v14M5 12h14"/></>,
    arrow: <><path d="M7 17 17 7M7 7h10v10"/></>,
    close: <><path d="m18 6-12 12M6 6l12 12"/></>,
    menu: <><path d="M4 6h16M4 12h16M4 18h16"/></>,
    download: <><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m7 10 5 5 5-5M12 15V3"/></>,
    check: <path d="m5 12 4 4L19 6"/>,
    clock: <><circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/></>,
    settings: <><circle cx="12" cy="12" r="3"/><path d="m19.4 15 .1.1 1.4 1.1-1.4 2.4-1.7-.7a8 8 0 0 1-1.5.9l-.3 1.8h-2.8l-.3-1.8a8 8 0 0 1-1.5-.9l-1.7.7-1.4-2.4 1.4-1.1A7 7 0 0 1 7 13l-1.8-.3V9.9L7 9.6a7 7 0 0 1 .8-1.5L6.4 6.7l1.4-2.4 1.7.7A8 8 0 0 1 11 4.1l.3-1.8h2.8l.3 1.8a8 8 0 0 1 1.5.9l1.7-.7L19 6.7l-1.4 1.4a7 7 0 0 1 .8 1.5l1.8.3v2.8l-1.8.3a7 7 0 0 1-1 2Z"/></>,
  };
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{paths[name] || paths.file}</svg>;
}

function readState() {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey));
    if (saved) return { jobs: saved.jobs || initialJobs, logs: saved.logs || initialLogs, predictions: saved.predictions || initialPredictions, recommendations: saved.recommendations || initialRecommendations };
  } catch (error) {
    console.warn("Could not read saved dashboard data.", error);
  }
  return { jobs: initialJobs, logs: initialLogs, predictions: initialPredictions, recommendations: initialRecommendations };
}
function App() {
  const [stored, setStored] = useState(readState);
  const { jobs, logs, predictions, recommendations } = stored;
  const [page, setPage] = useState(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get("signup") === "1" ? "Sign up" : params.get("signin") === "1" ? "Sign in" : "Overview";
  });
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("All statuses");
  const [toast, setToast] = useState("");
  const [modal, setModal] = useState(null);
  const [apiOnline, setApiOnline] = useState(false);
  const apiOnlineRef = useRef(false);
  const [apiMode, setApiMode] = useState("demo");
  const [apiSummary, setApiSummary] = useState(null);
  const [systemMetrics, setSystemMetrics] = useState(null);
  const [metricsHistory, setMetricsHistory] = useState([]);
  const [monitorConnection, setMonitorConnection] = useState("connecting");
  const [apiBase, setApiBase] = useState(localStorage.getItem("backupguard-api") || "http://localhost:8000");
  const [accessToken, setAccessToken] = useState(localStorage.getItem("backupguard-token") || "");
  const [accountRole, setAccountRole] = useState(localStorage.getItem("backupguard-role") || "");
  const [accountUsername, setAccountUsername] = useState(localStorage.getItem("backupguard-username") || "");
  const [riskInputs, setRiskInputs] = useState({ storage: 38, failures: 0, size: 70, duration: 40, network: 82, cpu: 45, memory: 55 });
  const [predictionResult, setPredictionResult] = useState(null);
  const [integrity, setIntegrity] = useState(null);
  const [recoveryResult, setRecoveryResult] = useState(null);
  const [busy, setBusy] = useState(false);
  const [jobForm, setJobForm] = useState({ name: "", type: "Full Backup", source: "", destination: "", schedule: "Daily" });

  const setCollection = useCallback((key, value) => setStored((current) => ({ ...current, [key]: typeof value === "function" ? value(current[key]) : value })), []);
  const apiRequest = useCallback(async (path, options = {}) => {
    const headers = new Headers(options.headers || {});
    if (accessToken) headers.set("Authorization", `Bearer ${accessToken}`);
    const response = await fetch(`${apiBase}${path}`, { ...options, headers });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.detail || `Request failed (${response.status})`);
    return data;
  }, [accessToken, apiBase]);

  useEffect(() => {
    try { localStorage.setItem(storageKey, JSON.stringify(stored)); } catch (error) { console.warn("Could not save dashboard data.", error); }
  }, [stored]);
  useEffect(() => {
    let active = true;
    fetch(`${apiBase}/api/health`, { signal: AbortSignal.timeout(2500) })
      .then(async (response) => {
        if (!response.ok) throw new Error("API unavailable");
        const health = await response.json();
        if (active) {
          apiOnlineRef.current = true;
          setApiOnline(true);
          setApiMode(health.data_mode || "demo");
        }
        const [summary, remoteLogs, remotePredictions, remoteRecommendations, remoteAccount] = await Promise.all([
          apiRequest("/api/dashboard/summary"), apiRequest("/api/logs"), apiRequest("/api/predictions/history"), apiRequest("/api/recommendations"),
          accessToken ? apiRequest("/api/auth/me") : Promise.resolve(null),
        ]);
        if (!active) return;
        setApiSummary(summary);
        if (remoteAccount?.username) {
          setAccountUsername(remoteAccount.username);
          localStorage.setItem("backupguard-username", remoteAccount.username);
        }
        setCollection("jobs", summary.jobs.map((job) => ({ ...job, time: job.time ? new Date(job.time).toLocaleString() : "Not yet run" })));
        setCollection("logs", remoteLogs.map((log) => ({ ...log, time: new Date(log.time).toLocaleString() })));
        if (remotePredictions.length) setCollection("predictions", remotePredictions.map((item) => ({ ...item, time: new Date(item.time).toLocaleString() })));
        if (remoteRecommendations.length) setCollection("recommendations", remoteRecommendations);
      })
      .catch(() => {
        if (active && apiOnlineRef.current) {
          apiOnlineRef.current = false;
          setApiOnline(false);
        }
      });
    return () => { active = false; };
  }, [accessToken, apiBase, apiRequest, setCollection]);
  useEffect(() => {
    if (!apiOnline) return undefined;
    const refresh = async () => {
      try { setApiSummary(await apiRequest("/api/dashboard/summary")); }
      catch (error) { console.warn("Could not refresh dashboard summary.", error); }
    };
    const timer = setInterval(refresh, 30000);
    return () => clearInterval(timer);
  }, [apiOnline, apiRequest]);
  useEffect(() => {
    if (!apiOnline) {
      setMonitorConnection("offline");
      return undefined;
    }
    let active = true;
    let socket;
    let retryTimer;
    async function connect() {
      try {
        const { ticket } = await apiRequest("/api/monitoring/ws-ticket", { method: "POST" });
        if (!active) return;
        if (typeof WebSocket === "undefined") {
          setMonitorConnection("unavailable");
          return;
        }
        const socketBase = apiBase.replace(/^http/, "ws");
        socket = new WebSocket(`${socketBase}/api/monitoring/ws?ticket=${encodeURIComponent(ticket)}`);
        socket.onopen = () => { if (active) setMonitorConnection("connected"); };
        socket.onmessage = (event) => {
          if (!active) return;
          const metrics = JSON.parse(event.data);
          setSystemMetrics(metrics);
          setMetricsHistory((history) => [...history, metrics].slice(-30));
        };
        socket.onerror = () => socket.close();
        socket.onclose = () => {
          if (!active) return;
          setMonitorConnection("reconnecting");
          retryTimer = setTimeout(connect, 5000);
        };
      } catch (error) {
        if (!active) return;
        console.warn("Could not start system monitoring stream.", error);
        setMonitorConnection("unavailable");
        retryTimer = setTimeout(connect, 10000);
      }
    }
    setMonitorConnection("connecting");
    connect();
    return () => {
      active = false;
      clearTimeout(retryTimer);
      if (socket && socket.readyState < WebSocket.CLOSING) socket.close();
    };
  }, [apiOnline, apiBase, apiRequest]);
  useEffect(() => {
    if (!toast) return undefined;
    const timer = setTimeout(() => setToast(""), 3800);
    return () => clearTimeout(timer);
  }, [toast]);

  const filteredJobs = useMemo(() => jobs.filter((job) => {
    const matchesText = `${job.name} ${job.id} ${job.type} ${job.status}`.toLowerCase().includes(query.toLowerCase());
    return matchesText && (statusFilter === "All statuses" || job.status === statusFilter);
  }), [jobs, query, statusFilter]);
  const successful = apiSummary?.successful ?? jobs.filter((job) => job.status === "Success").length;
  const failed = apiSummary?.failed ?? jobs.filter((job) => job.status === "Failed").length;
  const highRisk = apiSummary?.high_risk ?? jobs.filter((job) => job.risk >= 71).length;
  const successRate = apiSummary?.success_rate ?? (jobs.length ? Math.round((successful / jobs.length) * 1000) / 10 : 0);
  const accountInitials = accountUsername ? accountUsername.slice(0, 2).toUpperCase() : "BG";

  function notify(message) { setToast(message); }
  function navTo(item) {
    document.body.classList.remove("menu-open");
    setPage(item);
    setQuery("");
    const route = item === "Sign up" ? "?signup=1" : item === "Sign in" ? "?signin=1" : "";
    window.history.replaceState(null, "", `${window.location.pathname}${route}`);
  }

  async function saveJob(event) {
    event.preventDefault();
    const editing = modal?.job;
    const record = editing ? { ...editing, ...jobForm } : { ...jobForm, id: `BK-${Math.floor(1050 + Math.random() * 8900)}`, size: "—", duration: "—", status: "Scheduled", risk: 0, time: "Not yet run", storage: 50, failures: 0 };
    if (!jobForm.name.trim() || !jobForm.source.trim() || !jobForm.destination.trim()) { notify("Please complete all required job details."); return; }
    if (apiOnline) {
      try {
        const saved = await apiRequest(editing ? `/api/backups/${encodeURIComponent(editing.id)}` : "/api/backups", { method: editing ? "PUT" : "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: record.name, source: record.source, destination: record.destination, backup_type: record.type, schedule: record.schedule }) });
        record.id = saved.id;
      } catch (error) { notify(`Could not ${editing ? "update" : "create"} backup job: ${error.message}`); return; }
    }
    setCollection("jobs", (current) => editing ? current.map((job) => job.id === editing.id ? record : job) : [record, ...current]);
    setJobForm({ name: "", type: "Full Backup", source: "", destination: "", schedule: "Daily" });
    setModal(null);
    notify(editing ? "Backup job updated." : "Backup job added.");
  }

  function editJob(job) {
    setJobForm({ name: job.name, type: job.type, source: job.source, destination: job.destination, schedule: job.schedule || "Daily" });
    setModal({ type: "job", job });
  }
  async function removeJob(job) {
    if (!window.confirm(`Delete "${job.name}"? This removes the job from this dashboard.`)) return;
    if (apiOnline) {
      try { await apiRequest(`/api/backups/${encodeURIComponent(job.id)}`, { method: "DELETE" }); }
      catch (error) { notify(`Could not sync delete: ${error.message}`); return; }
    }
    setCollection("jobs", (current) => current.filter((entry) => entry.id !== job.id));
    notify("Backup job deleted.");
  }

  async function uploadLogs(file) {
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) { notify("Log file exceeds the 5 MB limit."); return; }
    if (!/\.(log|txt|csv)$/i.test(file.name)) { notify("Upload a .log, .txt, or .csv file."); return; }
    const text = await file.text();
    const parsed = text.split(/\r?\n/).filter(Boolean).map((line, index) => {
      const field = (name) => {
        const match = line.match(new RegExp(`(?:^|[,;\\s])${name}\\s*[:=]\\s*("[^"]*"|.+?)(?=\\s+(?:job|size|duration|status|error|message|timestamp)\\s*[:=]|[,;]|$)`, "i"));
        return match ? match[1].replace(/^"|"$/g, "").trim() : "";
      };
      const status = field("status");
      const error = field("error") || field("message");
      return { id: `UP-${Date.now()}-${index}`, job: field("job") || file.name.replace(/\.[^.]+$/, ""), time: field("timestamp") || new Date().toLocaleString(), level: /fail|error/i.test(`${status} ${error} ${line}`) ? "ERROR" : /warn/i.test(line) ? "WARN" : "INFO", message: error || line.trim() };
    });
    if (!parsed.length) { notify("No readable log lines found."); return; }
    if (apiOnline) {
      const body = new FormData(); body.append("file", file);
      try { await apiRequest("/api/logs/upload", { method: "POST", body }); }
      catch (error) { notify(`Log upload failed: ${error.message}`); return; }
    }
    setCollection("logs", (current) => [...parsed.reverse(), ...current]);
    notify(`Imported ${parsed.length} log ${parsed.length === 1 ? "entry" : "entries"}.`);
  }

  function calculateRisk(input) {
    const score = Math.max(0, Math.min(100, Math.round(
      (100 - input.storage) * 0.39 + input.failures * 11 +
      Math.min(input.size / 4, 17) + Math.min(input.duration / 5, 14) +
      (100 - input.network) * 0.2 + input.cpu * 0.07 + input.memory * 0.07 - 14
    )));
    return { risk: score, category: score > 70 ? "High" : score > 30 ? "Medium" : "Low" };
  }
  async function runPrediction(event) {
    event.preventDefault();
    setBusy(true);
    try {
      let result = calculateRisk(riskInputs);
      if (apiOnline) {
        try { result = await apiRequest("/api/predictions/predict", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ job_name: "On-demand assessment", storage_percent: Number(riskInputs.storage), previous_failures: Number(riskInputs.failures), backup_size_gb: Number(riskInputs.size), duration_minutes: Number(riskInputs.duration), network_performance: Number(riskInputs.network), cpu_utilization: Number(riskInputs.cpu), memory_utilization: Number(riskInputs.memory) }) }); }
        catch (error) { notify(`Prediction request failed: ${error.message}`); return; }
      }
      setPredictionResult(result);
      const record = { job: "On-demand assessment", ...result, reason: `${riskInputs.storage}% free storage · ${riskInputs.failures} recent failures`, time: "Just now" };
      setCollection("predictions", (current) => [record, ...current]);
      notify("Risk assessment complete.");
    } finally { setBusy(false); }
  }

  async function verifyFiles(original, backup) {
    if (!original || !backup) { notify("Select both the original and backup files."); return; }
    setBusy(true);
    try {
      const [originalHash, backupHash] = await Promise.all([original.arrayBuffer().then((data) => crypto.subtle.digest("SHA-256", data)), backup.arrayBuffer().then((data) => crypto.subtle.digest("SHA-256", data))]);
      const hex = (buffer) => Array.from(new Uint8Array(buffer), (byte) => byte.toString(16).padStart(2, "0")).join("");
      const result = { original: hex(originalHash), backup: hex(backupHash), match: hex(originalHash) === hex(backupHash), time: new Date().toLocaleString() };
      if (apiOnline) {
        try {
          const form = new FormData(); form.append("original", original); form.append("backup", backup);
          await apiRequest("/api/integrity/verify", { method: "POST", body: form });
        } catch (error) { notify(`Checked in browser; API: ${error.message}`); }
      }
      setIntegrity(result);
      notify(result.match ? "SHA-256 hashes match." : "Integrity mismatch detected.");
    } catch (error) { notify(`Verification failed: ${error.message}`); }
    finally { setBusy(false); }
  }

  async function testRecovery(file) {
    if (!file) { notify("Choose a backup file to test."); return; }
    setBusy(true);
    const started = performance.now();
    try {
      let result;
      if (apiOnline) {
        const form = new FormData(); form.append("file", file);
        result = await apiRequest("/api/recovery/test", { method: "POST", body: form });
      } else {
        const bytes = await file.arrayBuffer();
        await crypto.subtle.digest("SHA-256", bytes);
        result = { status: "Recovery ready", files_tested: 1, restored: 1, failed: 0, duration_ms: Math.round(performance.now() - started), message: "Readable sample verified in an isolated browser context. No production files were changed." };
      }
      setRecoveryResult(result);
      notify(result.status === "Recovery ready" ? "Recovery test passed." : "Recovery test reported a failure.");
    } catch (error) { setRecoveryResult({ status: "Test failed", files_tested: 1, restored: 0, failed: 1, message: error.message }); notify(`Recovery test failed: ${error.message}`); }
    finally { setBusy(false); }
  }

  function exportReport() {
    const rows = [
      ["BackupGuard AI — Operations Report", new Date().toLocaleString()],
      ["Total jobs", jobs.length], ["Successful backups", successful], ["Failed backups", failed], ["Success rate", `${successRate}%`],
      [], ["Job ID", "Backup name", "Type", "Status", "Risk", "Last executed"],
      ...jobs.map((job) => [job.id, job.name, job.type, job.status, `${job.risk}%`, job.time]),
      [], ["Predictions"], ...predictions.map((item) => [item.job, `${item.risk}%`, item.category, item.reason]),
      [], ["Recommendations"], ...recommendations.map((item) => [item.priority, item.title, item.status]),
    ];
    const csv = rows.map((row) => row.map((field) => `"${String(field ?? "").replace(/"/g, '""')}"`).join(",")).join("\r\n");
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    link.download = `backupguard-report-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click(); URL.revokeObjectURL(link.href); notify("Report exported as CSV.");
  }

  async function setRecommendationStatus(index, status) {
    const recommendation = recommendations[index];
    if (apiOnline && recommendation?.id) {
      try {
        await apiRequest(`/api/recommendations/${recommendation.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ status }) });
      } catch (error) {
        notify(`Could not update recommendation: ${error.message}`);
        return;
      }
    }
    setCollection("recommendations", (current) => current.map((item, i) => i === index ? { ...item, status } : item));
    notify(`Recommendation ${status.toLowerCase()}.`);
  }
  async function login(username, password) {
    const result = await apiRequest("/api/auth/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ username, password }) });
    localStorage.setItem("backupguard-token", result.access_token);
    localStorage.setItem("backupguard-role", result.role);
    localStorage.setItem("backupguard-username", username);
    setAccessToken(result.access_token);
    setAccountRole(result.role);
    setAccountUsername(username);
    notify(`Signed in as ${result.role}.`);
  }
  async function register(details) {
    const result = await apiRequest("/api/auth/register", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(details),
    });
    localStorage.setItem("backupguard-token", result.access_token);
    localStorage.setItem("backupguard-role", result.role);
    localStorage.setItem("backupguard-username", result.username || details.username);
    setAccessToken(result.access_token);
    setAccountRole(result.role);
    setAccountUsername(result.username || details.username);
    notify("Account created. You are signed in as a viewer.");
  }
  function logout() {
    localStorage.removeItem("backupguard-token");
    localStorage.removeItem("backupguard-role");
    localStorage.removeItem("backupguard-username");
    setAccessToken("");
    setAccountRole("");
    setAccountUsername("");
    notify("Signed out. API writes require administrator access.");
  }

  if (page === "Sign in" || page === "Sign up") {
    return <LoginPage
      mode={page === "Sign up" ? "signup" : "login"}
      apiOnline={apiOnline}
      onLogin={login}
      onRegister={register}
      onContinue={() => navTo("Overview")}
      onSwitchMode={(mode) => navTo(mode === "signup" ? "Sign up" : "Sign in")}
    />;
  }

  const titleMap = {
    "Overview": [accountUsername ? `Welcome, ${accountUsername}` : "Welcome to BackupGuard", "Here's what's happening across your backup environment today."],
    "System Monitoring": ["System monitoring", apiOnline ? "Live resource telemetry from the machine running the BackupGuard API." : "API disconnected · any displayed readings are last known and may be stale."],
    "Backup Jobs": ["Backup jobs", "Manage schedules, destinations, and backup health."],
    "Backup Logs": ["Backup logs", "Search parsed activity and investigate failures."],
    "Failure Prediction": ["Failure prediction", "Assess the likelihood of failure before the next backup run."],
    "Root Cause Analysis": ["Root cause analysis", "Understand the factors behind backup risk and recent failures."],
    "Recommendations": ["Recommendations", apiOnline && apiMode !== "demo" ? "Review saved actions; validate each against your own infrastructure." : "Illustrative sample actions; confirm the data before taking any action."],
    "Integrity Verification": ["Integrity verification", "Compare original and backup files with SHA-256 checksums."],
    "Recovery Testing": ["Recovery testing", "Confirm that backed-up files remain readable and recoverable."],
    "RPO & RTO Metrics": ["RPO & RTO metrics", "Configure recovery objectives and inspect available measurements."],
    "Storage Forecast": ["Storage forecast", "Review recorded job-level capacity values; destination history is not connected."],
    "Reports": ["Reports", "Export an operations snapshot for your backup environment."],
    "Settings": ["Settings", "Configure your API connection and local demonstration data."],
  };
  const currentTitle = titleMap[page] || titleMap.Overview;

  return <div className="app-shell">
    <aside className="sidebar">
      <a className="brand" href="#overview" onClick={(event) => { event.preventDefault(); navTo("Overview"); }}>
        <span className="brand-mark"><Icon name="shield" size={21}/></span><span className="brand-copy"><b>backupguard</b><small>INTELLIGENCE PLATFORM</small></span>
      </a>
      <div className="workspace-label">WORKSPACE</div>
      <div className="workspace-switch"><span className="workspace-dot"/> Acme Corporation <span className="chevron">⌄</span></div>
      <nav className="side-nav">
        {navigation.map((group) => <div className="nav-group" key={group.group}><div className="nav-heading">{group.group}</div>{group.items.map(([label, icon]) => <button key={label} className={`nav-item ${page === label ? "active" : ""}`} onClick={() => navTo(label)}><Icon name={icon}/><span>{label}</span>{label === "Failure Prediction" && <span className="nav-count">3</span>}</button>)}</div>)}
      </nav>
      <div className="sidebar-bottom">
        <div className="sidebar-health"><span className="health-icon"><Icon name="shield" size={17}/></span><div><b>{apiOnline ? (apiMode === "demo" ? "Demo API connected" : "API connected") : apiSummary ? "API offline" : "Demo workspace"}</b><small>{apiOnline ? (apiMode === "demo" ? "Using sample database records" : "Database records loaded") : apiSummary ? "Last synced records shown" : "Using local sample data"}</small></div><i/></div>
        <button className={`nav-item ${page === "Settings" ? "active" : ""}`} onClick={() => navTo("Settings")}><Icon name="settings"/><span>Settings</span></button>
        <div className="profile"><div className="avatar">{accountInitials}</div><div className="profile-copy"><b>{accountUsername || "Demo workspace"}</b><small>{accountRole || "Demo mode"}</small></div><span className="profile-more">···</span></div>
      </div>
    </aside>

    <main className="main-area">
      <header className="topbar">
        <button className="mobile-menu" onClick={() => document.body.classList.toggle("menu-open")} aria-label="Toggle navigation"><Icon name="menu"/></button>
        <div className="breadcrumb">Workspace <span>/</span> <b>{page}</b></div>
        <div className="topbar-right">
          <label className="searchbox"><Icon name="search" size={17}/><input value={search} onChange={(event) => { setSearch(event.target.value); setQuery(event.target.value); }} placeholder="Search anything..." /><kbd>⌘ K</kbd></label>
          <button className="icon-button notification-button" aria-label="Notifications" onClick={() => navTo("Recommendations")}><Icon name="bell"/><i/></button>
          <div className="top-divider"/>
          <div className="top-date"><b>{new Intl.DateTimeFormat(undefined, { weekday: "long", month: "long", day: "numeric" }).format(new Date())}</b><span>Last updated just now</span></div>
          {!accountRole && <button className="signup-shortcut" onClick={() => navTo("Sign up")}>Create account</button>}
          <button className="account-button" onClick={() => navTo(accountRole ? "Settings" : "Sign in")} aria-label={accountRole ? "Open account settings" : "Sign in"}>
            <span className="avatar top-avatar">{accountInitials}</span><span>{accountUsername || accountRole || "Sign in"}</span>
          </button>
        </div>
      </header>

      <div className="page-content">
        <div className="page-heading">
          <div><h1>{currentTitle[0]}</h1><p>{currentTitle[1]}</p></div>
          <div className="heading-actions"><span className={`api-badge ${apiOnline && apiMode !== "demo" ? "connected" : ""}`}><i/>{apiOnline ? (apiMode === "demo" ? "Demo records · API connected" : "Database connected") : apiSummary ? "Offline · cached records" : "Demo mode"}</span>
            {page === "Backup Jobs" && <button className="button button-primary" onClick={() => setModal({ type: "job" })}><Icon name="plus" size={17}/> New backup job</button>}
            {page === "Overview" && <button className="button button-outline" onClick={() => navTo("System Monitoring")}><Icon name="monitor" size={16}/> System monitoring</button>}
            {(page === "Reports" || page === "Overview") && <button className="button button-outline" onClick={exportReport}><Icon name="download" size={16}/> Export report</button>}
          </div>
        </div>

        {page === "Overview" && <Overview jobs={jobs} logs={logs} successful={successful} failed={failed} highRisk={highRisk} successRate={successRate} navigate={navTo} filteredJobs={filteredJobs} statusFilter={statusFilter} setStatusFilter={setStatusFilter} apiSummary={apiSummary} apiOnline={apiOnline} apiMode={apiMode} systemMetrics={systemMetrics} />}
        {page === "System Monitoring" && <SystemMonitoringPage metrics={systemMetrics} history={metricsHistory} connection={monitorConnection} apiOnline={apiOnline} />}
        {page === "Backup Jobs" && <JobsPage jobs={filteredJobs} statusFilter={statusFilter} setStatusFilter={setStatusFilter} onDelete={removeJob} onEdit={editJob} onAdd={() => setModal({ type: "job" })} />}
        {page === "Backup Logs" && <LogsPage logs={logs} onUpload={uploadLogs} />}
        {page === "Failure Prediction" && <PredictionPage inputs={riskInputs} setInputs={setRiskInputs} onSubmit={runPrediction} result={predictionResult} history={predictions} busy={busy} />}
        {page === "Root Cause Analysis" && <RootCausePage jobs={jobs} predictions={predictions} logs={logs} />}
        {page === "Recommendations" && <RecommendationsPage items={recommendations} onStatus={setRecommendationStatus} apiOnline={apiOnline} apiMode={apiMode} />}
        {page === "Integrity Verification" && <IntegrityPage onVerify={verifyFiles} result={integrity} busy={busy} />}
        {page === "Recovery Testing" && <RecoveryPage onTest={testRecovery} result={recoveryResult} busy={busy} />}
        {page === "RPO & RTO Metrics" && <RecoveryObjectives apiRequest={apiRequest} canEdit={Boolean(accessToken) && accountRole === "admin"} signedIn={Boolean(accessToken)} onSignIn={() => navTo("Sign in")} />}
        {page === "Storage Forecast" && <StoragePage jobs={jobs} apiOnline={apiOnline} apiMode={apiMode} />}
        {page === "Reports" && <ReportsPage jobs={jobs} predictions={predictions} onExport={exportReport} onPrint={() => window.print()} />}
        {page === "Settings" && <SettingsPage apiBase={apiBase} setApiBase={(value) => { setApiBase(value); localStorage.setItem("backupguard-api", value); }} apiOnline={apiOnline} accountRole={accountRole} onLogin={() => navTo("Sign in")} onLogout={logout} onReset={() => { if (window.confirm("Restore the original demonstration data?")) { setStored({ jobs: initialJobs, logs: initialLogs, predictions: initialPredictions, recommendations: initialRecommendations }); notify("Demo data restored."); } }} />}
      </div>
      <footer className="page-footer"><span>© {new Date().getFullYear()} BackupGuard AI</span><span><i/> {apiOnline ? (apiMode === "demo" ? "Demo database records" : "Database records") : apiSummary ? "Cached database records" : "Local demo data"} <span className="footer-divider">·</span> v1.0.0</span></footer>
    </main>

    {modal?.type === "job" && <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setModal(null); }}><form className="modal-card" onSubmit={saveJob}>
      <div className="modal-head"><div><h2>{modal.job ? "Edit backup job" : "Create backup job"}</h2><p>{modal.job ? "Update job details and schedule." : "Configure a new backup schedule."}</p></div><button type="button" className="icon-button" onClick={() => setModal(null)} aria-label="Close"><Icon name="close"/></button></div>
      <label>Job name<input required value={jobForm.name} onChange={(event) => setJobForm({ ...jobForm, name: event.target.value })} placeholder="e.g. Production database"/></label>
      <div className="form-grid"><label>Backup type<select value={jobForm.type} onChange={(event) => setJobForm({ ...jobForm, type: event.target.value })}><option>Full Backup</option><option>Incremental</option><option>Differential</option></select></label><label>Frequency<select value={jobForm.schedule} onChange={(event) => setJobForm({ ...jobForm, schedule: event.target.value })}><option>Hourly</option><option>Daily</option><option>Weekly</option></select></label></div>
      <label>Source location<input required value={jobForm.source} onChange={(event) => setJobForm({ ...jobForm, source: event.target.value })} placeholder="/srv/data"/></label>
      <label>Destination location<input required value={jobForm.destination} onChange={(event) => setJobForm({ ...jobForm, destination: event.target.value })} placeholder="s3://backup-vault/data"/></label>
      <div className="modal-actions"><button type="button" className="button button-outline" onClick={() => setModal(null)}>Cancel</button><button type="submit" className="button button-primary"><Icon name={modal.job ? "edit" : "plus"} size={16}/> {modal.job ? "Save changes" : "Create job"}</button></div>
    </form></div>}
    {toast && <div className="toast"><span className="toast-check"><Icon name="check" size={15}/></span>{toast}<button onClick={() => setToast("")} aria-label="Dismiss"><Icon name="close" size={15}/></button></div>}
  </div>;
}

function LoginPage({ mode, apiOnline, onLogin, onRegister, onContinue, onSwitchMode }) {
  const isSignup = mode === "signup";
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  async function submit(event) {
    event.preventDefault();
    setError("");
    setSubmitting(true);
    try {
      if (isSignup) {
        if (password !== confirmPassword) {
          setError("Passwords do not match.");
          return;
        }
        await onRegister({ name, email, username, password });
      } else {
        await onLogin(username, password);
      }
      onContinue();
    } catch (loginError) {
      setError(loginError.message || "Sign-in failed. Check your credentials and try again.");
    } finally {
      setSubmitting(false);
    }
  }

  return <main className="login-screen">
    <section className="login-showcase">
      <a className="login-brand" href="#overview" onClick={(event) => { event.preventDefault(); onContinue(); }}>
        <span className="brand-mark"><Icon name="shield" size={21}/></span>
        <span className="brand-copy"><b>backupguard</b><small>INTELLIGENCE PLATFORM</small></span>
      </a>
      <div className="login-showcase-copy">
        <span className="login-eyebrow"><i/> BACKUP OPERATIONS, IN CONTROL</span>
        <h1>Keep every backup<br/>within reach.</h1>
        <p>Monitor backup health, anticipate risk, and stay ready to recover — all from one secure workspace.</p>
        <div className="login-preview">
          <div className="login-preview-head"><span><i/> Environment health</span><b>Live overview</b></div>
          <div className="login-preview-score"><span>Recovery readiness</span><strong>91<small>%</small></strong></div>
          <div className="login-preview-meter"><i/></div>
          <div className="login-preview-foot"><span><i/> Backups verified</span><b>All systems monitored</b></div>
        </div>
      </div>
      <div className="login-showcase-footer"><Icon name="shield" size={15}/> Built for resilient backup operations</div>
    </section>
    <section className="login-form-side">
      <div className="login-card">
        <div className="login-mobile-brand"><span className="brand-mark"><Icon name="shield" size={21}/></span><b>backupguard</b></div>
        <span className={`login-api-status ${apiOnline ? "online" : ""}`}><i/>{apiOnline ? "API connected" : "Demo workspace"}</span>
        <span className="login-form-eyebrow">{isSignup ? "GET STARTED" : "WELCOME BACK"}</span>
        <h2>{isSignup ? "Create your account" : "Sign in to your account"}</h2>
        <p className="login-subtitle">{isSignup ? "Create an account to access your backup workspace." : "Enter your credentials to access your backup workspace."}</p>
        <form className="login-form" onSubmit={submit}>
          {isSignup && <>
            <label htmlFor="signup-name">Full name</label>
            <input id="signup-name" autoComplete="name" required maxLength={120} value={name} onChange={(event) => setName(event.target.value)} placeholder="Enter your full name"/>
            <label className="login-extra-label" htmlFor="signup-email">Work email</label>
            <input id="signup-email" type="email" autoComplete="email" required maxLength={254} value={email} onChange={(event) => setEmail(event.target.value)} placeholder="you@company.com"/>
          </>}
          <label htmlFor="login-username">Username</label>
          <input id="login-username" autoComplete="username" required minLength={3} maxLength={32} pattern="[A-Za-z0-9_.-]+" value={username} onChange={(event) => setUsername(event.target.value)} placeholder="Enter your username"/>
          <div className="login-password-label"><label htmlFor="login-password">Password</label><span>Secure access</span></div>
          <div className="login-password-field"><input id="login-password" type={showPassword ? "text" : "password"} autoComplete={isSignup ? "new-password" : "current-password"} required minLength={isSignup ? 8 : undefined} value={password} onChange={(event) => setPassword(event.target.value)} placeholder={isSignup ? "Create a password (8+ characters)" : "Enter your password"}/><button type="button" onClick={() => setShowPassword((visible) => !visible)} aria-label={showPassword ? "Hide password" : "Show password"}>{showPassword ? "Hide" : "Show"}</button></div>
          {isSignup && <>
            <div className="login-password-label"><label htmlFor="confirm-password">Confirm password</label></div>
            <div className="login-password-field"><input id="confirm-password" type={showPassword ? "text" : "password"} autoComplete="new-password" required minLength={8} value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} placeholder="Enter your password again"/></div>
          </>}
          {error && <p className="login-error" role="alert">{error}{!apiOnline && <span> Check that the local API is running, or continue in demo mode.</span>}</p>}
          <button className="button button-primary login-submit" type="submit" disabled={submitting}><span>{submitting ? (isSignup ? "Creating account…" : "Signing in…") : (isSignup ? "Create account" : "Sign in")}</span><Icon name="arrow" size={16}/></button>
        </form>
        <p className="login-switch">{isSignup ? "Already have an account?" : "New to BackupGuard?"} <button onClick={() => onSwitchMode(isSignup ? "login" : "signup")}>{isSignup ? "Sign in" : "Create an account"}</button></p>
        <div className="login-demo">
          <div><span className="login-demo-icon"><Icon name="spark" size={16}/></span><span><b>Just exploring?</b><small>Use the sample workspace without signing in.</small></span></div>
          <button className="login-demo-button" onClick={onContinue}>Continue in demo mode <Icon name="arrow" size={14}/></button>
        </div>
        <p className="login-security"><Icon name="shield" size={14}/>{isSignup ? "New accounts start with viewer access." : "Your session is stored in this browser."}</p>
      </div>
      <button className="login-back" onClick={onContinue}>← Back to dashboard</button>
    </section>
  </main>;
}

function Overview({ jobs, logs, successful, failed, highRisk, successRate, navigate, filteredJobs, statusFilter, setStatusFilter, apiSummary, apiOnline, apiMode, systemMetrics }) {
  const completed = (apiSummary?.successful || 0) + (apiSummary?.failed || 0);
  const statusCounts = ["Success", "Failed", "Warning", "Scheduled", "Running", "Pending"].map((status) => ({
    status,
    count: jobs.filter((job) => job.status.toLowerCase() === status.toLowerCase()).length,
  })).filter((item) => item.count > 0);
  const warnings = systemMetrics?.threshold_violations || [];
  return <>
    {(warnings.length > 0 || failed > 0) && <div className="overview-alert"><div className="alert-symbol">!</div><div className="alert-text"><b>{warnings.length ? "System threshold alert" : "Failed backup jobs recorded"}</b><span>{warnings.length ? warnings.join(" ") : `${failed} failed ${failed === 1 ? "job is" : "jobs are"} present in the current dataset.`}</span></div><button onClick={() => navigate(warnings.length ? "System Monitoring" : "Backup Jobs")}>Review details <Icon name="arrow" size={15}/></button></div>}
    <div className="stats-grid">
      <StatCard title="Backup jobs" value={apiSummary?.total_jobs ?? jobs.length} note={<><span className="note-dot blue"/>{apiOnline ? (apiMode === "demo" ? "Sample database records" : "Database records") : apiSummary ? "Cached database records · API offline" : "Local sample records"}</>} icon="harddrive" tone="blue"/>
      <StatCard title="Successful" value={successful} note={<><span className="note-dot green"/>Recorded job status</>} icon="shield" tone="green"/>
      <StatCard title="Failed" value={failed} note={<><span className="note-dot red"/>Recorded job status</>} icon="activity" tone="red"/>
      <StatCard title="Success rate" value={`${successRate}%`} note={<><span className="note-dot blue"/>Of completed jobs{apiSummary?.average_duration_minutes != null ? ` · ${apiSummary.average_duration_minutes} min avg` : ""}</>} icon="chart" tone="orange"/>
    </div>
    <div className="analytics-grid">
      <section className="panel performance-panel"><PanelHeading title="Job status breakdown" subtitle="Counts from the current backup job records"/><div className="status-breakdown">{statusCounts.length ? statusCounts.map(({ status, count }) => <div className="status-breakdown-row" key={status}><span className={`status-pill ${status.toLowerCase()}`}>{status}</span><div className="status-breakdown-track"><i className={`status-breakdown-fill ${status.toLowerCase()}`} style={{ width: `${Math.max(3, count / Math.max(1, jobs.length) * 100)}%` }}/></div><b>{count}</b></div>) : <div className="monitor-empty">No backup job records yet.</div>}</div><div className="chart-summary"><span><b>{completed || successful + failed}</b> completed jobs</span><span><b>{apiSummary?.scheduled ?? jobs.filter((job) => job.status === "Scheduled").length}</b> scheduled</span></div></section>
      <section className="panel readiness-panel"><PanelHeading title="Live host snapshot" subtitle={systemMetrics ? systemMetrics.machine : "Waiting for telemetry"} action={<button className="text-button" onClick={() => navigate("System Monitoring")}>Open monitor <Icon name="arrow" size={14}/></button>}/>{systemMetrics ? <div className="host-snapshot">{[["CPU", systemMetrics.cpu_percent], ["Memory", systemMetrics.memory_percent], ["Disk", systemMetrics.disk_percent]].map(([label, value]) => <div className="host-snapshot-row" key={label}><span>{label}</span><div className="status-breakdown-track"><i className={`status-breakdown-fill ${Number(value) >= 90 ? "failed" : "success"}`} style={{ width: `${value}%` }}/></div><b>{value}%</b></div>)}<small>Measured on {systemMetrics.machine} · {monitorTime(systemMetrics.measured_at)}</small></div> : <div className="monitor-empty">{apiOnline ? "Connecting to the system monitor…" : "Connect the API to view live system metrics."}</div>}</section>
    </div>
    <div className="lower-grid">
      <section className="panel jobs-panel"><PanelHeading title="Recent backup jobs" subtitle={!apiOnline ? (apiSummary ? "Last synced database records · API currently offline" : "Sample records from the local demo dataset") : apiMode === "demo" ? "Sample records stored in the connected database" : "Current records from your backup database"} action={<button className="text-button" onClick={() => navigate("Backup Jobs")}>View all <Icon name="arrow" size={14}/></button>}/>
        <div className="table-controls"><span className="table-count">Showing <b>{filteredJobs.length}</b> of {jobs.length} jobs</span><select className="small-select" value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}><option>All statuses</option><option>Success</option><option>Failed</option><option>Warning</option><option>Scheduled</option></select></div>
        <JobsTable jobs={filteredJobs.slice(0, 5)} compact/>
      </section>
      <section className="panel activity-panel"><PanelHeading title="Recent activity" subtitle="Latest recorded backup events" action={<button className="more-button" onClick={() => navigate("Backup Logs")}>···</button>}/><div className="timeline">
        {logs.slice(0, 4).map((log) => <div className="timeline-item" key={log.id}><span className={`timeline-icon ${log.level.toLowerCase()}`}>{log.level === "ERROR" ? "!" : log.level === "WARN" ? "⌁" : <Icon name="check" size={13}/>}</span><div className="timeline-copy"><b>{log.level === "ERROR" ? "Backup failed" : log.level === "WARN" ? "Backup warning" : "Recorded event"}</b><span>{log.job} — {log.message}</span><small>{log.time}</small></div></div>)}
        {!logs.length && <div className="monitor-empty">No activity records yet.</div>}
        </div><button className="activity-link" onClick={() => navigate("Backup Logs")}>View all activity <Icon name="arrow" size={14}/></button></section>
    </div>
    <div className="overview-bottom"><section className="panel risk-panel"><PanelHeading title="Recorded risk levels" subtitle="Stored risk scores across backup jobs"/><div className="risk-distribution"><div className="risk-bar">{["low", "medium", "high"].map((level) => { const count = jobs.filter((job) => level === "high" ? job.risk >= 71 : level === "medium" ? job.risk > 30 && job.risk < 71 : job.risk <= 30).length; return <i key={level} className={`risk-${level}`} style={{ width: `${jobs.length ? count / jobs.length * 100 : 0}%` }}/>; })}</div><div className="risk-legend"><span><i className="risk-low-dot"/>Low <b>{jobs.filter((job) => job.risk <= 30).length}</b></span><span><i className="risk-medium-dot"/>Medium <b>{jobs.filter((job) => job.risk > 30 && job.risk < 71).length}</b></span><span><i className="risk-high-dot"/>High <b>{highRisk}</b></span></div><div className="risk-explainer"><span className="risk-shield"><Icon name="shield" size={16}/></span><span><b>Data note</b><small>{apiMode === "demo" ? "Illustrative demo risk scores" : "Risk values stored per job record"}</small></span></div></div><button className="activity-link" onClick={() => navigate("Failure Prediction")}>Open risk analysis <Icon name="arrow" size={14}/></button></section></div>
  </>;
}

function StatCard({ title, value, note, icon, tone }) { return <article className="stat-card"><div className="stat-top"><span>{title}</span><span className={`stat-icon ${tone}`}><Icon name={icon} size={17}/></span></div><div className="stat-value">{value}</div><div className="stat-foot"><span>{note}</span></div></article>; }
function PanelHeading({ title, subtitle, action }) { return <div className="panel-heading"><div><h2>{title}</h2><p>{subtitle}</p></div>{action}</div>; }

function formatBytes(bytes) {
  if (!Number.isFinite(bytes)) return "—";
  const units = ["B", "KB", "MB", "GB", "TB"];
  let value = bytes;
  let unitIndex = 0;
  while (value >= 1024 && unitIndex < units.length - 1) { value /= 1024; unitIndex += 1; }
  return `${value.toFixed(unitIndex ? 1 : 0)} ${units[unitIndex]}`;
}
function formatRate(kbps) { return kbps >= 1024 ? `${(kbps / 1024).toFixed(2)} MB/s` : `${kbps.toFixed(1)} KB/s`; }
function monitorTime(timestamp) { return new Date(timestamp).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" }); }

function SystemMonitoringPage({ metrics, history, connection, apiOnline }) {
  const [visibleSeries, setVisibleSeries] = useState(["cpu_percent", "memory_percent", "disk_percent"]);
  const series = [
    { key: "cpu_percent", label: "CPU", color: "cpu" },
    { key: "memory_percent", label: "Memory", color: "memory" },
    { key: "disk_percent", label: "Disk", color: "disk" },
  ];
  const chartPoints = (key) => history.map((entry, index) => {
    const x = history.length > 1 ? index / (history.length - 1) * 600 : 600;
    const y = 96 - Math.max(0, Math.min(100, entry[key])) / 100 * 84;
    return `${x},${y}`;
  }).join(" ");
  const cards = metrics ? [
    { title: "CPU utilization", value: `${metrics.cpu_percent}%`, detail: "Processor load", key: "cpu_percent", tone: "blue" },
    { title: "Memory usage", value: `${metrics.memory_percent}%`, detail: `${formatBytes(metrics.memory_used_bytes)} used of ${formatBytes(metrics.memory_total_bytes)}`, key: "memory_percent", tone: "purple" },
    { title: "Disk usage", value: `${metrics.disk_percent}%`, detail: `${formatBytes(metrics.disk_free_bytes)} free of ${formatBytes(metrics.disk_total_bytes)}`, key: "disk_percent", tone: "green" },
  ] : [];
  const networkPeak = Math.max(1, ...history.map((entry) => entry.network_sent_kbps + entry.network_received_kbps));
  const peakValue = (key) => history.length ? Math.max(...history.map((entry) => entry[key])).toFixed(1) : "—";
  return <>
    {!apiOnline && <div className="monitor-notice"><b>API is offline</b><span>Start the backend to connect live monitoring. Displayed readings are never substituted with sample telemetry.</span></div>}
    <section className="monitor-hero">
      <div className="monitor-hero-main">
        <div className="monitor-host-icon"><Icon name="monitor" size={22}/></div>
        <div className="monitor-hero-copy">
          <span className="monitor-eyebrow">MONITORING THIS DEVICE</span>
          <h2>{metrics?.machine || (apiOnline ? "Waiting for host data…" : "No host connected")}</h2>
          <p>{metrics?.platform || "Connect the local API to read this device's system metrics."}</p>
        </div>
        <span className={`monitor-connection ${connection}`}><i/>{connection === "connected" ? "Live" : connection === "reconnecting" ? "Reconnecting" : connection === "connecting" ? "Connecting" : connection === "offline" ? "API offline" : "Unavailable"}</span>
      </div>
      <div className="monitor-hero-foot">
        <span><i className={connection === "connected" ? "live-dot" : ""}/>{connection === "connected" ? "Streaming live" : connection === "reconnecting" ? "Stream interrupted · retrying" : connection === "offline" ? "Backend is not connected" : "Waiting for live readings"}</span>
        <span>{metrics ? `Last update ${monitorTime(metrics.measured_at)} · every 3 seconds` : "Host metrics are never replaced with demo readings"}</span>
      </div>
    </section>
    {metrics && <div className="monitor-metrics-grid">{cards.map((card) => {
      const value = Number(metrics[card.key]);
      const level = value >= 90 ? "critical" : value >= 75 ? "elevated" : "normal";
      return <article className={`panel monitor-metric-card ${level}`} key={card.key}>
        <div className="monitor-metric-heading"><span>{card.title}</span><span className={`monitor-state-label ${level}`}>{level === "normal" ? "Normal" : level === "elevated" ? "Elevated" : "High"}</span></div>
        <div className="monitor-metric-value"><strong>{card.value}</strong><span className={`monitor-metric-icon ${card.tone}`}><Icon name={card.key === "cpu_percent" ? "activity" : card.key === "memory_percent" ? "harddrive" : "chart"} size={17}/></span></div>
        <p>{card.detail}</p>
        <div className="monitor-meter" role="progressbar" aria-label={card.title} aria-valuenow={value} aria-valuemin="0" aria-valuemax="100"><i className={`${card.tone} ${level}`} style={{ width: `${value}%` }}/></div>
      </article>;
    })}
      <article className="panel monitor-metric-card network-card">
        <div className="monitor-metric-heading"><span>Network throughput</span><span className={`network-live-label ${connection === "connected" ? "" : "paused"}`}><i/>{connection === "connected" ? "Live" : connection === "offline" ? "Offline" : "Paused"}</span></div>
        <div className="network-directions">
          {[["Download", metrics.network_received_kbps, "download"], ["Upload", metrics.network_sent_kbps, "upload"]].map(([label, rate, direction]) => <div className="network-direction" key={label}>
            <span className={`network-direction-icon ${direction}`}><Icon name="download" size={15}/></span>
            <span className="network-direction-copy"><small>{label}</small><b>{formatRate(rate)}</b></span>
          </div>)}
        </div>
        <div className="network-meter-pair" aria-label="Recent network throughput">
          <i className="download" style={{ width: `${Math.min(100, metrics.network_received_kbps / networkPeak * 100)}%` }}/>
          <i className="upload" style={{ width: `${Math.min(100, metrics.network_sent_kbps / networkPeak * 100)}%` }}/>
        </div>
        <p>Host-wide traffic · not per backup job</p>
      </article>
    </div>}
    {metrics?.threshold_violations?.length > 0 && <div className="monitor-alert"><b>Resource threshold reached</b>{metrics.threshold_violations.map((warning) => <span key={warning}>{warning}</span>)}</div>}
    <section className="panel monitor-history-panel">
      <PanelHeading title="Resource activity" subtitle={history.length > 1 ? `Recent live readings · sampled every 3 seconds` : "Waiting for additional live readings"} action={metrics && <span className={`monitor-connection monitor-chart-status ${connection}`}><i/>{connection === "connected" ? "Live data" : "Last known"}</span>}/>
      {history.length > 1 ? <>
        <div className="monitor-chart-summary">{series.map(({ key, label }) => <div key={key}><span className={`monitor-series-dot ${label.toLowerCase()}`}/><span>{label} peak</span><b>{peakValue(key)}%</b></div>)}</div>
        <div className="monitor-line-chart">
          <div className="monitor-chart-labels"><span>100%</span><span>75%</span><span>50%</span><span>25%</span><span>0%</span></div>
          <svg viewBox="0 0 600 100" preserveAspectRatio="none" role="img" aria-label="Live CPU, memory, and disk usage chart"><path className="monitor-gridline" d="M0 12H600M0 33H600M0 54H600M0 75H600M0 96H600"/>{series.filter(({ key }) => visibleSeries.includes(key)).map(({ key, color }) => <polyline key={key} className={`monitor-line ${color}`} points={chartPoints(key)}/>)}</svg>
          <div className="monitor-chart-axis"><span>{monitorTime(history[0].measured_at)}</span><span>Now · {monitorTime(history[history.length - 1].measured_at)}</span></div>
          <div className="monitor-chart-legend" aria-label="Toggle chart series">{series.map(({ key, label, color }) => <button className={visibleSeries.includes(key) ? "selected" : ""} aria-pressed={visibleSeries.includes(key)} key={key} onClick={() => setVisibleSeries((current) => current.includes(key) ? current.filter((entry) => entry !== key) : [...current, key])}><i className={color}/>{label}</button>)}</div>
        </div>
      </> : <div className="monitor-empty">Live utilization history will build as readings arrive. Historical values are not fabricated.</div>}
    </section>
    {metrics && <p className="monitor-measured-at">{connection === "connected" ? "Last measured" : "Last received"} {monitorTime(metrics.measured_at)} · host-local CPU, memory, disk, and network statistics</p>}
  </>;
}

function JobsTable({ jobs, compact, onDelete, onEdit }) {
  if (!jobs.length) return <div className="empty-state"><span className="empty-icon"><Icon name="harddrive" size={22}/></span><b>No backup jobs found</b><span>Try changing your search or filters.</span></div>;
  return <div className="table-scroll" role="region" aria-label="Backup jobs" tabIndex="0"><table className={compact ? "data-table compact-table" : "data-table"}><thead><tr><th>BACKUP JOB</th><th>TYPE</th>{!compact && <th>SIZE</th>}<th>STATUS</th><th>RISK SCORE</th><th>LAST EXECUTED</th>{onDelete && <th/>}</tr></thead><tbody>{jobs.map((job) => <tr key={job.id}><td><div className="job-cell"><span className="job-mini-icon"><Icon name="harddrive" size={15}/></span><span><b>{job.name}</b><small>{job.id}</small></span></div></td><td>{job.type}</td>{!compact && <td>{job.size}</td>}<td><span className={`status-pill ${job.status.toLowerCase()}`}><i/>{job.status}</span></td><td><span className={`risk-number ${job.risk >= 71 ? "high" : job.risk > 30 ? "medium" : ""}`}>{job.risk}%</span><div className="mini-progress"><i className={job.risk >= 71 ? "high" : job.risk > 30 ? "medium" : ""} style={{ width: `${job.risk}%` }}/></div></td><td>{job.time}</td>{onDelete && <td className="table-actions">{onEdit && <button className="row-action" title="Edit job" aria-label={`Edit ${job.name}`} onClick={() => onEdit(job)}><Icon name="edit" size={14}/></button>}<button className="row-action" title="Delete job" aria-label={`Delete ${job.name}`} onClick={() => onDelete(job)}><Icon name="trash" size={14}/></button></td>}</tr>)}</tbody></table></div>;
}

function JobsPage({ jobs, statusFilter, setStatusFilter, onDelete, onEdit, onAdd }) {
  const [type, setType] = useState("All types");
  const shown = jobs.filter((job) => type === "All types" || job.type === type);
  return <><div className="page-toolbar"><div className="filter-group"><select className="filter-select" value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}><option>All statuses</option><option>Success</option><option>Failed</option><option>Warning</option><option>Scheduled</option></select><select className="filter-select" value={type} onChange={(event) => setType(event.target.value)}><option>All types</option><option>Full Backup</option><option>Incremental</option><option>Differential</option></select></div><button className="button button-primary" onClick={onAdd}><Icon name="plus" size={17}/> New backup job</button></div><section className="panel full-table-panel"><div className="table-controls"><span className="table-count">All jobs <b>{shown.length}</b></span><span className="table-count">Schedules run in local environment time</span></div><JobsTable jobs={shown} onDelete={onDelete} onEdit={onEdit}/></section><div className="notice-card"><span className="notice-icon"><Icon name="shield" size={18}/></span><div><b>Protect your backup destinations</b><p>Keep at least one separate, access-controlled copy of your critical backups. Review destination permissions regularly.</p></div></div></>;
}

function LogsPage({ logs, onUpload }) {
  const [filter, setFilter] = useState("");
  const inputRef = React.useRef(null);
  const displayed = logs.filter((log) => `${log.job} ${log.message} ${log.level}`.toLowerCase().includes(filter.toLowerCase()));
  return <><div className="page-toolbar"><label className="searchbox in-page"><Icon name="search" size={17}/><input value={filter} onChange={(event) => setFilter(event.target.value)} placeholder="Search logs..."/></label><input ref={inputRef} className="visually-hidden" type="file" accept=".log,.txt,.csv,text/plain,text/csv" onChange={(event) => { onUpload(event.target.files[0]); event.target.value = ""; }}/><button className="button button-primary" onClick={() => inputRef.current?.click()}><Icon name="plus" size={17}/> Upload log file</button></div><section className="panel logs-panel"><div className="table-controls"><span className="table-count"><b>{displayed.length}</b> log entries</span><span className="log-retention"><Icon name="clock" size={14}/> Retained locally</span></div><div className="log-list">{displayed.map((log) => <div className="log-row" key={log.id}><span className={`log-level ${log.level.toLowerCase()}`}>{log.level}</span><span className="log-time">{log.time}</span><span className="log-job">{log.job}</span><p>{log.message}</p><button className="row-action" aria-label={`View ${log.id}`} title={log.id}>···</button></div>)}</div></section><div className="notice-card"><span className="notice-icon"><Icon name="file" size={18}/></span><div><b>Log upload requirements</b><p>Upload .log, .txt, or .csv files up to 5 MB. Entries are parsed locally; API sync is available when connected.</p></div></div></>;
}

function PredictionPage({ inputs, setInputs, onSubmit, result, history, busy }) {
  const fieldConfig = [["storage", "Available storage", "%", 0, 100], ["failures", "Previous failures", "runs", 0, 10], ["size", "Backup size", "GB", 0, 1000], ["duration", "Typical duration", "min", 0, 600], ["network", "Network performance", "%", 0, 100], ["cpu", "CPU utilization", "%", 0, 100], ["memory", "Memory utilization", "%", 0, 100]];
  return <div className="prediction-layout"><div><section className="panel prediction-form-panel"><PanelHeading title="Assess backup risk" subtitle="Enter current job and environment metrics."/><form onSubmit={onSubmit}><div className="input-grid">{fieldConfig.map(([key, label, unit, min, max]) => <label className="range-field" key={key}><span>{label}<b>{inputs[key]} <small>{unit}</small></b></span><input type="range" min={min} max={max} value={inputs[key]} onChange={(event) => setInputs((prev) => ({ ...prev, [key]: Number(event.target.value) }))}/><small className="range-scale"><span>{min} {unit}</span><span>{max} {unit}</span></small></label>)}</div><button className="button button-primary predict-button" disabled={busy}><Icon name="activity" size={16}/>{busy ? "Analyzing…" : "Predict failure risk"}</button></form></section><section className="panel model-info"><span className="model-icon"><Icon name="spark" size={18}/></span><div><b>About this prediction</b><p>{result?.model_name ? `${result.model_name} is trained on generated demonstration data, not your actual backup history.` : "The connected Random Forest uses generated training data. Offline scoring is a deterministic illustrative formula. Neither is validated for production predictions."}</p></div></section></div><div><section className="panel prediction-result"><PanelHeading title="Prediction result" subtitle="Most recent assessment"/>{result ? <><div className={`prediction-gauge ${result.category.toLowerCase()}`}><div className="gauge-top"><span>FAILURE PROBABILITY</span><span className={`risk-tag ${result.category.toLowerCase()}`}>{result.category} risk</span></div><div className="gauge-number">{result.risk}<small>%</small></div><div className="gauge-track"><i style={{ width: `${result.risk}%` }}/></div><p>{result.explanation || (result.risk > 70 ? "This job has a high likelihood of failure. Review storage and recent failed runs." : result.risk > 30 ? "Some risk factors are present. Monitor destination capacity and network health." : "Current operating conditions look healthy.")}</p></div><div className="result-factors"><b>Contributing factors</b><Factor label="Available storage" value={inputs.storage} adverse={inputs.storage < 20}/><Factor label="Previous failures" value={inputs.failures} suffix=" recent" adverse={inputs.failures > 0}/><Factor label="Network performance" value={inputs.network} suffix="%" adverse={inputs.network < 50}/></div></> : <div className="empty-prediction"><span className="prediction-orbit"><Icon name="activity" size={25}/></span><b>Ready to analyze</b><span>Run an assessment to see the predicted risk and contributing factors.</span></div>}</section></div><section className="panel prediction-history"><PanelHeading title="Prediction history" subtitle="Recent risk assessments"/><div className="history-list">{history.slice(0, 5).map((entry, index) => <div className="history-row" key={`${entry.job}-${entry.time}-${index}`}><div><b>{entry.job}</b><small>{entry.time} · {entry.reason}</small></div><span className={`risk-tag ${entry.category.toLowerCase()}`}>{entry.category} · {entry.risk}%</span></div>)}</div></section></div>;
}
function Factor({ label, value, suffix = "%", adverse }) { return <div className="factor-row"><span><i className={adverse ? "factor-alert" : ""}/>{label}</span><b className={adverse ? "factor-value-alert" : ""}>{value}{suffix}</b></div>; }

function RootCausePage({ jobs, predictions, logs }) {
  const issue = jobs.find((job) => job.status === "Failed") || jobs.find((job) => job.risk >= 60) || jobs[0];
  const relevantLogs = logs.filter((entry) => entry.job === issue?.name || entry.level === "ERROR").slice(0, 2);
  return <><section className="panel root-summary"><div className="root-summary-icon"><Icon name="scan" size={21}/></div><div><span className="eyebrow">JOB RECORD REVIEW</span><h2>{issue?.name || "No backup job records"}</h2><p>{issue ? `Stored job status: ${issue.status}. This view does not have live destination telemetry.` : "Add a backup job to review its recorded fields."}</p></div>{issue && <span className={`risk-tag ${issue.risk > 70 ? "high" : issue.risk > 30 ? "medium" : "low"}`}>{issue.risk}% stored risk score</span>}</section><div className="root-grid"><section className="panel"><PanelHeading title="Recorded job indicators" subtitle="Database fields only; these do not confirm a root cause"/>{issue ? <div className="cause-list"><div className="cause-row"><span className="cause-rank blue">01</span><div className="cause-copy"><b>Recorded available space</b><small>{Number.isFinite(Number(issue.storage)) ? `${issue.storage}% on the job record; not a live destination measurement.` : "No available-space value is recorded."}</small></div></div><div className="cause-row"><span className="cause-rank orange">02</span><div className="cause-copy"><b>Previous failures</b><small>{issue.failures ?? 0} failures recorded for this job.</small></div></div><div className="cause-row"><span className="cause-rank">03</span><div className="cause-copy"><b>Backup status</b><small>{issue.status} is the status currently stored for this job.</small></div></div></div> : <div className="empty-state">No job indicators are available.</div>}<div className="disclaimer"><Icon name="file" size={16}/><span>Risk scores may be illustrative demo records. Confirm job details and infrastructure telemetry before making operational decisions.</span></div></section><section className="panel"><PanelHeading title="Supporting log entries" subtitle="Recent records related to this job"/>{relevantLogs.length ? <div className="supporting-logs">{relevantLogs.map((entry) => <div key={entry.id}><span className={`log-level ${entry.level.toLowerCase()}`}>{entry.level}</span><b>{entry.time}</b><p>{entry.message}</p></div>)}</div> : <div className="empty-state">No matching log entries found.</div>}</section></div><section className="panel plain-language"><span className="notice-icon"><Icon name="spark" size={18}/></span><div><b>In plain English</b><p>{issue ? `${issue.name} has a stored status of ${issue.status} and a risk score of ${issue.risk}%. The available-space and failure fields above are recorded job values; this view cannot confirm why a job failed without connected destination and host telemetry.` : "No job records are available to review."}</p><small>Latest recorded assessment: {predictions[0]?.time || "No assessment yet"}</small></div></section></>;
}

function RecommendationsPage({ items, onStatus, apiOnline, apiMode }) {
  const isSample = !apiOnline || apiMode === "demo";
  return <><div className="notice-card"><span className="notice-icon"><Icon name="spark" size={18}/></span><div><b>{isSample ? "Illustrative sample recommendations" : "Stored workspace recommendations"}</b><p>{isSample ? "These seeded examples are not generated from live infrastructure or verified production conditions." : "These saved actions are not automatically validated against live infrastructure."}</p></div></div><div className="recommendation-overview"><div className="recommendation-count"><span className="rec-count-icon"><Icon name="spark" size={19}/></span><div><b>{items.filter((item) => item.status === "Needs review").length} actions need review</b><small>Recommendations are suggestions only. No production data is changed automatically.</small></div></div><span className="recommendation-refresh"><Icon name="clock" size={15}/> Updated just now</span></div><div className="recommendation-list">{items.map((item, index) => <article className="panel recommendation-card" key={`${item.title}-${index}`}><div className="rec-card-top"><span className={`priority-pill ${item.priority.toLowerCase()}`}><i/>{item.priority} priority</span><span className={`rec-status ${item.status.toLowerCase().replace(" ", "-")}`}>{item.status}</span></div><h2>{item.title}</h2><p>{item.description}</p><div className="rec-benefit"><Icon name="arrow" size={15}/><span><b>Expected benefit</b>Reduce failure likelihood and improve recovery readiness.</span></div>{item.status === "Needs review" && <div className="rec-actions"><button className="button button-outline" onClick={() => onStatus(index, "Dismissed")}>Dismiss</button><button className="button button-primary" onClick={() => onStatus(index, "Approved")}><Icon name="check" size={15}/> Approve action</button></div>}</article>)}</div><div className="notice-card"><span className="notice-icon"><Icon name="shield" size={18}/></span><div><b>Administrator approval required</b><p>Recommendations never delete files or modify production backups. Validate and execute suggested actions using your approved operational procedures.</p></div></div></>;
}

function IntegrityPage({ onVerify, result, busy }) {
  const originalRef = React.useRef(null); const backupRef = React.useRef(null);
  return <><section className="panel integrity-card"><div className="integrity-title"><span className="large-feature-icon"><Icon name="shield" size={23}/></span><div><h2>Verify backup integrity</h2><p>Compare the SHA-256 hash of an original file with its backup copy.</p></div></div><div className="file-pair"><label className="file-drop"><span className="file-drop-icon"><Icon name="file" size={20}/></span><b>Original file</b><small>Select the source file to verify</small><input ref={originalRef} type="file"/><span className="file-choose">Choose file</span></label><div className="compare-arrow"><Icon name="arrow" size={19}/></div><label className="file-drop"><span className="file-drop-icon"><Icon name="harddrive" size={20}/></span><b>Backup file</b><small>Select the corresponding backup</small><input ref={backupRef} type="file"/><span className="file-choose">Choose file</span></label></div><div className="integrity-note"><Icon name="shield" size={16}/><span>Files are read in your browser for comparison. They are not uploaded or changed.</span></div><button className="button button-primary verify-button" disabled={busy} onClick={() => onVerify(originalRef.current.files[0], backupRef.current.files[0])}><Icon name="check" size={16}/>{busy ? "Verifying…" : "Compare SHA-256 hashes"}</button></section>{result && <section className={`panel integrity-result ${result.match ? "match" : "mismatch"}`}><div className="integrity-result-head"><span className="result-round-icon"><Icon name={result.match ? "check" : "close"} size={19}/></span><div><b>{result.match ? "Integrity verified" : "Integrity mismatch detected"}</b><small>{result.match ? "The original and backup contents are identical." : "The file hashes differ. The backup may be incomplete or altered."}</small></div><span className={`result-word ${result.match ? "green-text" : "red-text"}`}>{result.match ? "MATCH" : "MISMATCH"}</span></div><div className="hash-row"><span>Original SHA-256</span><code>{result.original}</code></div><div className="hash-row"><span>Backup SHA-256</span><code>{result.backup}</code></div><small className="result-time">Verified {result.time}</small></section>}<section className="panel process-panel"><PanelHeading title="How verification works" subtitle="A local, read-only integrity check"/><div className="process-steps">{[["01", "Select files", "Choose the original and corresponding backup."], ["02", "Calculate hashes", "SHA-256 fingerprints are calculated in your browser."], ["03", "Compare", "Matching fingerprints confirm identical file contents."]].map((step) => <div key={step[0]}><span>{step[0]}</span><b>{step[1]}</b><small>{step[2]}</small></div>)}</div></section></>;
}

function RecoveryPage({ onTest, result, busy }) {
  const fileRef = React.useRef(null);
  return <><div className="recovery-intro"><div className="large-feature-icon recovery-icon"><Icon name="rotate" size={23}/></div><div><h2>Test your recovery readiness</h2><p>Run a safe readability check on a sample backup file. This test never writes to production locations.</p></div></div><section className="panel recovery-card"><div className="recovery-safe"><Icon name="shield" size={17}/><span><b>Isolated test</b> · No files are restored over production data.</span></div><label className="recovery-upload"><span className="file-drop-icon"><Icon name="file" size={20}/></span><b>Choose a backup sample</b><small>Select a local backup file to check whether it can be read.</small><input ref={fileRef} type="file"/><span className="file-choose">Browse files</span></label><button className="button button-primary verify-button" disabled={busy} onClick={() => onTest(fileRef.current.files[0])}><Icon name="rotate" size={16}/>{busy ? "Testing…" : "Run recovery test"}</button></section>{result && <section className={`panel recovery-result ${result.failed ? "mismatch" : "match"}`}><div className="integrity-result-head"><span className="result-round-icon"><Icon name={result.failed ? "close" : "check"} size={19}/></span><div><b>{result.status}</b><small>{result.message}</small></div><span className={`result-word ${result.failed ? "red-text" : "green-text"}`}>{result.failed ? "FAILED" : "READY"}</span></div><div className="recovery-metrics"><span><b>{result.files_tested || 1}</b><small>Files tested</small></span><span><b>{result.restored || 0}</b><small>Readable</small></span><span><b>{result.failed || 0}</b><small>Failed</small></span><span><b>{result.duration_ms || 0}<small> ms</small></b><small>Duration</small></span></div></section>}<div className="notice-card"><span className="notice-icon"><Icon name="shield" size={18}/></span><div><b>Production safety</b><p>This sample checks readability in an isolated browser context. It does not write files, replace originals, or demonstrate a full environment restore.</p></div></div></>;
}

function StoragePage({ jobs, apiOnline, apiMode }) {
  const capacityRecords = jobs.filter((job) => Number.isFinite(Number(job.storage)) && Number(job.storage) > 0);
  const averageFree = capacityRecords.length ? Math.round(capacityRecords.reduce((sum, job) => sum + Number(job.storage), 0) / capacityRecords.length) : null;
  const lowSpace = capacityRecords.filter((job) => Number(job.storage) < 20).length;
  const sourceLabel = !apiOnline ? "Local sample records" : apiMode === "demo" ? "Demo database records" : "Stored database fields";
  return <><div className="stats-grid storage-stats"><StatCard title="Average recorded free space" value={averageFree == null ? "—" : `${averageFree}%`} note={<><span className="note-dot blue"/>{sourceLabel}; not live telemetry</>} icon="harddrive" tone="blue"/><StatCard title="Low-space records" value={lowSpace} note={<><span className="note-dot orange"/>Recorded values below 20%</>} icon="activity" tone="orange"/><StatCard title="Forecast availability" value="Unavailable" note={<><span className="note-dot blue"/>No destination time series</>} icon="chart" tone="green"/></div><section className="panel forecast-panel"><PanelHeading title="Capacity forecast" subtitle="A forecast needs repeated, time-stamped measurements"/><div className="forecast-empty"><span className="large-feature-icon"><Icon name="chart" size={21}/></span><div><b>Not enough destination history</b><p>Backup destinations are not connected to a storage telemetry source. No growth curve or time-to-full estimate is shown.</p></div></div></section><section className="panel destination-panel"><PanelHeading title="Stored job capacity fields" subtitle="These values are not live readings from backup destinations"/>{capacityRecords.length ? <div className="destination-list">{capacityRecords.map((job) => <div className="destination-row" key={job.id}><span className="destination-icon"><Icon name="harddrive" size={17}/></span><div className="destination-name"><b>{job.name}</b><small>{job.destination}</small></div><div className="destination-meter"><div><i className={job.storage < 20 ? "danger" : ""} style={{ width: `${job.storage}%` }}/></div><small>{job.storage}% free space recorded</small></div><span className={`destination-state ${job.storage < 20 ? "danger-text" : ""}`}>{job.storage < 20 ? "Low record" : "Recorded"}</span></div>)}</div> : <div className="monitor-empty">No capacity values are recorded on the current jobs.</div>}</section></>;
}

function ReportsPage({ jobs, predictions, onExport, onPrint }) {
  const successful = jobs.filter((job) => job.status === "Success").length; const failed = jobs.filter((job) => job.status === "Failed").length;
  return <><section className="report-hero"><div><span className="eyebrow">OPERATIONS SUMMARY</span><h2>Your backup health at a glance</h2><p>Generate a CSV snapshot or print this page and save it as a PDF.</p></div><div className="report-actions"><button className="button button-outline" onClick={onPrint}><Icon name="report" size={16}/> Print / Save PDF</button><button className="button button-primary" onClick={onExport}><Icon name="download" size={16}/> Download CSV</button></div></section><div className="stats-grid report-stats"><StatCard title="Jobs monitored" value={jobs.length} note="Current environment" icon="harddrive" tone="blue"/><StatCard title="Successful" value={successful} note="Current job records" icon="shield" tone="green"/><StatCard title="Failed" value={failed} note="Requires review" icon="activity" tone="red"/><StatCard title="Predictions" value={predictions.length} note="Recorded assessments" icon="scan" tone="orange"/></div><section className="panel report-preview"><PanelHeading title="Report preview" subtitle="Included in your export"/><div className="report-sections">{[["Backup health", `${successful} successful · ${failed} failed`, "shield"], ["Risk assessments", `${predictions.length} assessments on record`, "activity"], ["Recommendations", "Preventive actions and approval status", "spark"], ["Capacity trends", "Sample utilization and planning estimate", "chart"]].map(([title, detail, icon]) => <div key={title}><span className="destination-icon"><Icon name={icon} size={17}/></span><span><b>{title}</b><small>{detail}</small></span><Icon name="check" size={16}/></div>)}</div></section><div className="notice-card"><span className="notice-icon"><Icon name="file" size={18}/></span><div><b>Export format</b><p>CSV downloads are spreadsheet-friendly. Print / Save PDF uses your browser's print dialog. Reports include current records and are not audited compliance documents.</p></div></div></>;
}

function SettingsPage({ apiBase, setApiBase, apiOnline, accountRole, onLogin, onLogout, onReset }) {
  const [input, setInput] = useState(apiBase);
  const [saved, setSaved] = useState(false);
  return <div className="settings-layout"><section className="panel settings-card"><PanelHeading title="Backend connection" subtitle="Connect the dashboard to the FastAPI service"/><div className="settings-status"><span className={`api-badge ${apiOnline ? "connected" : ""}`}><i/>{apiOnline ? "Connected" : "Not connected"}</span><span>Health check: <code>{input}/api/health</code></span></div><label className="settings-label">API base URL<input value={input} onChange={(event) => { setInput(event.target.value); setSaved(false); }} placeholder="http://localhost:8000"/></label><p className="settings-help">When the API is unavailable, interactions use this browser's local storage. Start the backend from the <code>backend</code> folder to enable persistence and ML predictions.</p><button className="button button-primary" onClick={() => { setApiBase(input.replace(/\/+$/, "")); setSaved(true); }}>{saved ? <Icon name="check" size={16}/> : <Icon name="arrow" size={16}/>} {saved ? "Connection saved" : "Save connection"}</button></section><section className="panel settings-card"><PanelHeading title="API account" subtitle="Manage access to role-protected backend operations"/>{accountRole ? <div className="settings-account"><span className="api-badge connected"><i/>{accountRole} account</span><button className="button button-outline" onClick={onLogout}>Sign out</button></div> : <><p className="settings-help">Sign in with an API account to enable role-protected operations and synchronized access.</p><button className="button button-primary" onClick={onLogin}>Open sign-in page <Icon name="arrow" size={16}/></button></>}</section><section className="panel settings-card"><PanelHeading title="Demo data" subtitle="Restore the built-in example dashboard records"/><p className="settings-help">Reset your local demonstration jobs, logs, predictions, and recommendations. This does not affect a connected backend database.</p><button className="button button-outline" onClick={onReset}>Restore demo data</button></section><div className="notice-card"><span className="notice-icon"><Icon name="shield" size={18}/></span><div><b>Local demonstration mode</b><p>Sample records are clearly illustrative. Use a configured backend and organization-approved credentials before handling operational backup data.</p></div></div></div>;
}

export default App;
