import React, { useCallback, useEffect, useRef, useState } from "react";

const path = "/api/recovery/objectives";
const empty = { jobs: [], records: [] };
const defaultTargets = { rpo: "1440", rto: "240" };
const showNumber = (value) => value == null ? "—" : Number(value).toLocaleString();

export default function RecoveryObjectives({ apiRequest, canEdit, signedIn, onSignIn }) {
  const [data, setData] = useState(empty);
  const [jobId, setJobId] = useState("");
  const [targets, setTargets] = useState(defaultTargets);
  const [sampleJob, setSampleJob] = useState("");
  const [loading, setLoading] = useState(true);
  const [connected, setConnected] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [feedback, setFeedback] = useState("");
  const [confirmDelete, setConfirmDelete] = useState("");
  const fileRef = useRef(null);

  const read = useCallback(() => apiRequest(path), [apiRequest]);
  useEffect(() => {
    let active = true;
    setConnected(false);
    setData(empty);
    setLoading(true);
    setError("");
    read().then((result) => {
      if (active) {
        setData(result);
        setConnected(true);
      }
    }).catch(() => {
      if (active) setError("Could not load recovery objectives. Start the API and check the connection or sign in.");
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [read]);

  function chooseJob(id) {
    const saved = data.records.find((record) => record.job_id === id);
    setJobId(id);
    setTargets(saved ? { rpo: String(saved.rpo_target_minutes), rto: String(saved.rto_target_minutes) } : defaultTargets);
    setFeedback("");
  }

  async function change(run, success) {
    setBusy(true);
    setError("");
    setFeedback("");
    try {
      await run();
      setFeedback(success);
      try {
        setData(await read());
        setConnected(true);
      } catch {
        setConnected(false);
        setError("The change was saved, but the table could not reload. Reopen this page to refresh it.");
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  function save(event) {
    event.preventDefault();
    if (!canEdit || !connected || !jobId || busy) return;
    change(() => apiRequest(path + "/" + encodeURIComponent(jobId), {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ rpo_target_minutes: Number(targets.rpo), rto_target_minutes: Number(targets.rto) }),
    }), "Recovery targets saved.");
  }

  function sample(event) {
    event.preventDefault();
    if (!canEdit || !connected || !sampleJob || busy || !fileRef.current?.files[0]) return;
    const form = new FormData();
    form.set("file", fileRef.current.files[0]);
    change(() => apiRequest(path + "/" + encodeURIComponent(sampleJob) + "/sample", {
      method: "POST", body: form,
    }), "Sample restored and verified.");
  }

  const disabled = !canEdit || !connected || busy;
  return <div className="rpo-rto-page">
    <section className="panel rpo-panel" aria-labelledby="rpo-intro">
      <h2 id="rpo-intro">RPO / RTO</h2>
      <p><strong>RPO</strong> is how much recent data you can afford to lose. <strong>RTO</strong> is how long you can afford to be down.</p>
      <p>Actual job metrics stay blank until job-run or restore measurements are available. Demo job records are not measurements.</p>
      {!canEdit && <div className="rpo-warning">
        <div><strong>Administrator sign-in required to save changes</strong>
          <p>{signedIn ? "Your viewer account can read records but cannot change them." : "Saved changes are protected by the backend administrator role."}</p></div>
        {!signedIn && <button className="button button-outline" onClick={onSignIn}>Sign in</button>}
      </div>}
    </section>
    {error && <div className="rpo-warning" role="alert">{error}</div>}
    {feedback && <div className="rpo-status" role="status">{feedback}</div>}
    <section className="panel rpo-panel" aria-labelledby="rpo-config">
      <h2 id="rpo-config">Configure RPO / RTO</h2>
      <p>Changes are saved to the connected backend database. Select the same job to edit its targets.</p>
      <form onSubmit={save}>
        <div className="rpo-fields">
          <label><span id="rpo-job-label">Backup job</span><select aria-labelledby="rpo-job-label" value={jobId} onChange={(e) => chooseJob(e.target.value)} required disabled={!connected || busy}>
            <option value="">{loading ? "Loading backup jobs…" : "Select a backup job"}</option>
            {data.jobs.map((job) => <option key={job.id} value={job.id}>{job.name} ({job.id})</option>)}
          </select></label>
          <label>RPO target (minutes)<input type="number" min="0" max="525600" step="1" required disabled={disabled} value={targets.rpo} onChange={(e) => setTargets({ ...targets, rpo: e.target.value })}/></label>
          <label>RTO target (minutes)<input type="number" min="0" max="525600" step="1" required disabled={disabled} value={targets.rto} onChange={(e) => setTargets({ ...targets, rto: e.target.value })}/></label>
        </div>
        <button className="button button-primary" disabled={disabled || !jobId}>Save configuration</button>
      </form>
    </section>
    <section className="panel rpo-panel" aria-labelledby="rpo-records">
      <h2 id="rpo-records">Saved records</h2>
      <p>{connected ? `${data.records.length} record${data.records.length === 1 ? "" : "s"} from the connected backend` : loading ? "Loading saved records…" : "Saved records unavailable"}</p>
      {connected && !data.records.length && <div className="empty-state">No recovery targets saved yet.</div>}
      {!!data.records.length && <div className="rpo-table"><table>
        <thead><tr>{["Backup job", "RPO target (min)", "Actual RPO (min)", "RTO target (min)", "Actual RTO (min)", "RPO status", "Actions"].map((label) => <th key={label} scope="col">{label}</th>)}</tr></thead>
        <tbody>{data.records.map((row) => <tr key={row.job_id}>
          <th scope="row">{row.job_name}</th>
          <td>{showNumber(row.rpo_target_minutes)}</td><td>{showNumber(row.actual_rpo_minutes)}</td>
          <td>{showNumber(row.rto_target_minutes)}</td><td>{showNumber(row.actual_rto_minutes)}</td>
          <td>{row.rpo_status || "—"}</td>
          <td>{confirmDelete === row.job_id ? <div className="rpo-actions">
            <button className="button button-outline" disabled={disabled} onClick={() => {
              setConfirmDelete("");
              change(() => apiRequest(path + "/" + encodeURIComponent(row.job_id), { method: "DELETE" }), "Recovery targets deleted. The backup job was not changed.");
            }}>Confirm delete</button>
            <button className="button button-outline" onClick={() => setConfirmDelete("")}>Cancel</button>
          </div> : <button className="button button-outline" aria-label={`Delete targets for ${row.job_name}`} disabled={disabled} onClick={() => setConfirmDelete(row.job_id)}>Delete</button>}</td>
        </tr>)}</tbody>
      </table></div>}
    </section>
    <details className="panel rpo-panel rpo-sample">
      <summary>Optional: measure an isolated sample restore</summary>
      <p>Use a non-sensitive sample file up to 5 MB. The API makes and verifies a temporary backup and restore, then removes the sample files. This does not measure production RPO or RTO.</p>
      <form onSubmit={sample}>
        <div className="rpo-fields">
          <label><span id="rpo-sample-job-label">Configured backup job</span><select aria-labelledby="rpo-sample-job-label" required value={sampleJob} disabled={disabled} onChange={(e) => setSampleJob(e.target.value)}>
            <option value="">Select a configured job</option>
            {data.records.map((row) => <option key={row.job_id} value={row.job_id}>{row.job_name}</option>)}
          </select></label>
          <label>Sample file<input type="file" ref={fileRef} required disabled={disabled}/></label>
        </div>
        <button className="button button-outline" disabled={disabled || !data.records.some((row) => row.job_id === sampleJob)}>Run sample restore</button>
      </form>
      {data.records.filter((row) => row.sample_snapshot_at).map((row) => <p key={row.job_id} className="rpo-measurement">
        <strong>{row.job_name}:</strong> {showNumber(row.sample_restore_ms)} ms to restore and verify the sample. Sample backup completed {new Date(row.sample_snapshot_at).toLocaleString()}.
      </p>)}
    </details>
  </div>;
}
