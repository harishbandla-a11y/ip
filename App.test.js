import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import "@testing-library/jest-dom";
import App from "./App";

beforeEach(() => {
  localStorage.clear();
  window.history.replaceState(null, "", "/");
  if (!AbortSignal.timeout) {
    Object.defineProperty(AbortSignal, "timeout", { configurable: true, value: () => undefined });
  }
  global.fetch = jest.fn().mockResolvedValue({ ok: false });
});

afterEach(() => {
  localStorage.clear();
  window.history.replaceState(null, "", "/");
  delete global.fetch;
  delete global.WebSocket;
});

test("renders the overview dashboard and its backup health metrics", () => {
  render(<App />);

  expect(screen.getByRole("heading", { name: "Welcome to BackupGuard" })).toBeInTheDocument();
  expect(screen.queryByText("Alex Morgan")).not.toBeInTheDocument();
  expect(screen.getAllByText("Demo workspace").length).toBeGreaterThan(0);
  expect(screen.getByText("Backup jobs")).toBeInTheDocument();
  expect(screen.getByText("Job status breakdown")).toBeInTheDocument();
  expect(screen.getByText("Live host snapshot")).toBeInTheDocument();
  expect(screen.getByText("Production Database")).toBeInTheDocument();
});

test("shows an explicit offline state instead of fabricated host telemetry", () => {
  render(<App />);

  fireEvent.click(screen.getByRole("button", { name: "System Monitoring" }));

  expect(screen.getByRole("heading", { name: "System monitoring" })).toBeInTheDocument();
  expect(screen.getByText("API is offline")).toBeInTheDocument();
  expect(screen.getByText("No host connected")).toBeInTheDocument();
  expect(screen.getByText(/Historical values are not fabricated/)).toBeInTheDocument();
});

test("opens system monitoring directly from the overview and closes the mobile menu", async () => {
  render(<App />);

  document.body.classList.add("menu-open");
  fireEvent.click(screen.getByRole("button", { name: "System monitoring" }));

  expect(document.body).not.toHaveClass("menu-open");
  expect(await screen.findByRole("heading", { name: "System monitoring" })).toBeInTheDocument();
});

test("does not display an invented storage forecast", () => {
  render(<App />);

  fireEvent.click(screen.getByRole("button", { name: "Storage Forecast" }));

  expect(screen.getByText("Not enough destination history")).toBeInTheDocument();
  expect(screen.getByText(/No growth curve or time-to-full estimate is shown/)).toBeInTheDocument();
  expect(screen.queryByText("Nov 21 (est.)")).not.toBeInTheDocument();
});

test("renders live metrics delivered over the monitoring websocket", async () => {
  const metrics = {
    machine: "TestHost",
    platform: "Test OS",
    cpu_percent: 42,
    memory_percent: 57,
    memory_used_bytes: 600,
    memory_total_bytes: 1000,
    disk_percent: 31,
    disk_used_bytes: 300,
    disk_total_bytes: 1000,
    disk_free_bytes: 700,
    network_sent_kbps: 8,
    network_received_kbps: 12,
    threshold_violations: [],
    measured_at: new Date().toISOString(),
  };
  class MockWebSocket {
    static CLOSING = 2;
    readyState = 0;
    constructor(url) {
      this.url = url;
      setTimeout(() => {
        this.readyState = 1;
        this.onopen?.();
        this.onmessage?.({ data: JSON.stringify(metrics) });
        this.onmessage?.({ data: JSON.stringify({ ...metrics, cpu_percent: 36, measured_at: new Date(Date.now() + 3000).toISOString() }) });
      }, 0);
    }
    close() {
      this.readyState = 3;
      this.onclose?.();
    }
  }
  global.WebSocket = MockWebSocket;
  global.fetch.mockImplementation((url) => {
    let data = [];
    if (url.endsWith("/api/health")) data = { status: "ok", data_mode: "demo" };
    else if (url.endsWith("/api/dashboard/summary")) data = { jobs: [], total_jobs: 0, successful: 0, failed: 0, high_risk: 0, success_rate: 0 };
    else if (url.endsWith("/api/monitoring/ws-ticket")) data = { ticket: "one-time-test-ticket" };
    return Promise.resolve({ ok: true, json: () => Promise.resolve(data) });
  });
  render(<App />);

  await waitFor(() => expect(screen.getByText("Demo API connected")).toBeInTheDocument());
  fireEvent.click(screen.getByRole("button", { name: "System Monitoring" }));

  expect(await screen.findByText("TestHost")).toBeInTheDocument();
  expect(screen.getByText("36%")).toBeInTheDocument();
  expect(screen.getByText("57%")).toBeInTheDocument();
  const cpuToggle = await screen.findByRole("button", { name: "CPU" });
  expect(cpuToggle).toHaveAttribute("aria-pressed", "true");
  expect(document.querySelector(".monitor-line.cpu")).toBeInTheDocument();
  fireEvent.click(cpuToggle);
  expect(cpuToggle).toHaveAttribute("aria-pressed", "false");
  expect(document.querySelector(".monitor-line.cpu")).not.toBeInTheDocument();
});

test("creates a backup job and saves it to local dashboard storage", async () => {
  render(<App />);

  fireEvent.click(screen.getByRole("button", { name: "Backup Jobs" }));
  fireEvent.click(screen.getAllByRole("button", { name: /New backup job/ })[0]);
  fireEvent.change(screen.getByLabelText("Job name"), { target: { value: "Nightly billing archive" } });
  fireEvent.change(screen.getByLabelText("Source location"), { target: { value: "/srv/billing" } });
  fireEvent.change(screen.getByLabelText("Destination location"), { target: { value: "s3://vault/billing" } });
  fireEvent.click(screen.getByRole("button", { name: "Create job" }));

  expect(await screen.findByText("Nightly billing archive")).toBeInTheDocument();
  await waitFor(() => {
    const saved = JSON.parse(localStorage.getItem("backupguard-state-v1"));
    expect(saved.jobs.some((job) => job.name === "Nightly billing archive")).toBe(true);
  });
});

test("opens the dedicated sign-in screen and allows demo access", async () => {
  render(<App />);

  fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
  expect(screen.getByRole("heading", { name: "Sign in to your account" })).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: /Continue in demo mode/ }));

  expect(await screen.findByRole("heading", { name: "Welcome to BackupGuard" })).toBeInTheDocument();
});

test("signs in through the API and stores the returned session", async () => {
  global.fetch.mockImplementation((url) => {
    let data = [];
    if (url.endsWith("/api/health")) data = { status: "ok", data_mode: "demo" };
    else if (url.endsWith("/api/dashboard/summary")) data = { jobs: [], total_jobs: 0, successful: 0, failed: 0, high_risk: 0, success_rate: 0 };
    else if (url.endsWith("/api/auth/login")) data = { access_token: "test-session-token", role: "admin" };
    return Promise.resolve({ ok: true, json: () => Promise.resolve(data) });
  });
  render(<App />);

  await waitFor(() => expect(screen.getByText("Demo API connected")).toBeInTheDocument());
  fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
  fireEvent.change(screen.getByLabelText("Username"), { target: { value: "admin" } });
  fireEvent.change(screen.getByLabelText("Password"), { target: { value: "correct-password" } });
  fireEvent.click(screen.getByRole("button", { name: "Sign in", exact: true }));

  expect(await screen.findByRole("heading", { name: "Welcome, admin" })).toBeInTheDocument();
  expect(localStorage.getItem("backupguard-token")).toBe("test-session-token");
  expect(localStorage.getItem("backupguard-role")).toBe("admin");
  expect(localStorage.getItem("backupguard-username")).toBe("admin");
});

test("shows a clear message when API authentication is rejected", async () => {
  global.fetch.mockImplementation((url) => {
    const isLogin = url.endsWith("/api/auth/login");
    const data = isLogin
      ? { detail: "Invalid username or password" }
      : url.endsWith("/api/health") ? { status: "ok", data_mode: "demo" }
        : url.endsWith("/api/dashboard/summary") ? { jobs: [], total_jobs: 0, successful: 0, failed: 0, high_risk: 0, success_rate: 0 } : [];
    return Promise.resolve({
      ok: !isLogin,
      json: () => Promise.resolve(data),
    });
  });
  render(<App />);

  await waitFor(() => expect(screen.getByText("Demo API connected")).toBeInTheDocument());
  fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
  fireEvent.change(screen.getByLabelText("Username"), { target: { value: "admin" } });
  fireEvent.change(screen.getByPlaceholderText("Enter your password"), { target: { value: "wrong-password" } });
  fireEvent.click(screen.getByRole("button", { name: "Sign in", exact: true }));

  expect(await screen.findByRole("alert")).toHaveTextContent("Invalid username or password");
  expect(localStorage.getItem("backupguard-token")).toBeNull();
});

test("registers an account through the sign-up page", async () => {
  global.fetch.mockImplementation((url) => {
    let data = [];
    if (url.endsWith("/api/health")) data = { status: "ok", data_mode: "demo" };
    else if (url.endsWith("/api/dashboard/summary")) data = { jobs: [], total_jobs: 0, successful: 0, failed: 0, high_risk: 0, success_rate: 0 };
    else if (url.endsWith("/api/auth/register")) data = { access_token: "new-user-token", role: "viewer" };
    return Promise.resolve({ ok: true, json: () => Promise.resolve(data) });
  });
  render(<App />);

  await waitFor(() => expect(screen.getByText("Demo API connected")).toBeInTheDocument());
  fireEvent.click(screen.getByRole("button", { name: "Create account" }));
  expect(screen.getByRole("heading", { name: "Create your account" })).toBeInTheDocument();

  fireEvent.change(screen.getByLabelText("Full name"), { target: { value: "Jamie Rivera" } });
  fireEvent.change(screen.getByLabelText("Work email"), { target: { value: "jamie@example.com" } });
  fireEvent.change(screen.getByLabelText("Username"), { target: { value: "jamie_rivera" } });
  fireEvent.change(screen.getByLabelText("Password"), { target: { value: "safe-password-123" } });
  fireEvent.change(screen.getByLabelText("Confirm password"), { target: { value: "safe-password-123" } });
  fireEvent.click(screen.getByRole("button", { name: "Create account", exact: true }));

  expect(await screen.findByRole("heading", { name: "Welcome, jamie_rivera" })).toBeInTheDocument();
  expect(localStorage.getItem("backupguard-token")).toBe("new-user-token");
  expect(localStorage.getItem("backupguard-role")).toBe("viewer");
  expect(localStorage.getItem("backupguard-username")).toBe("jamie_rivera");
  expect(global.fetch).toHaveBeenCalledWith(
    "http://localhost:8000/api/auth/register",
    expect.objectContaining({ method: "POST" })
  );
});

test("opens signup directly from the signup URL", () => {
  window.history.replaceState(null, "", "/?signup=1");
  render(<App />);

  expect(screen.getByRole("heading", { name: "Create your account" })).toBeInTheDocument();
});
