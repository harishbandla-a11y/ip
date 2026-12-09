from uuid import uuid4

from fastapi.testclient import TestClient

from app.main import app, parse_log_line


def test_health_and_seeded_jobs():
    with TestClient(app) as client:
        health = client.get("/api/health").json()
        assert health["status"] == "ok"
        assert health["data_mode"] == "demo"
        jobs = client.get("/api/backups").json()
        assert len(jobs) >= 5
        assert any(job["name"] == "Analytics Warehouse" for job in jobs)


def test_dashboard_summary_uses_database_records():
    with TestClient(app) as client:
        jobs = client.get("/api/backups").json()
        summary = client.get("/api/dashboard/summary").json()

        assert summary["data_source"] == "database"
        assert summary["total_jobs"] == len(jobs)
        assert summary["successful"] == sum(job["status"].lower() == "success" for job in jobs)
        assert summary["failed"] == sum(job["status"].lower() == "failed" for job in jobs)
        assert 0 <= summary["success_rate"] <= 100
        assert summary["average_duration_minutes"] is not None
        assert summary["recorded_backup_size_gb"] > 0


def test_system_monitoring_metrics_and_websocket_ticket():
    with TestClient(app) as client:
        metrics = client.get("/api/monitoring/system")
        assert metrics.status_code == 200
        assert {
            "machine", "platform", "cpu_percent", "memory_percent",
            "memory_used_bytes", "memory_total_bytes", "disk_percent",
            "disk_used_bytes", "disk_total_bytes", "disk_free_bytes",
            "network_sent_kbps", "network_received_kbps",
            "threshold_violations", "measured_at",
        } <= metrics.json().keys()
        assert 0 <= metrics.json()["cpu_percent"] <= 100
        assert 0 <= metrics.json()["memory_percent"] <= 100
        assert 0 <= metrics.json()["disk_percent"] <= 100

        ticket = client.post("/api/monitoring/ws-ticket")
        assert ticket.status_code == 200
        with client.websocket_connect(f"/api/monitoring/ws?ticket={ticket.json()['ticket']}") as websocket:
            live_metrics = websocket.receive_json()
            assert live_metrics["machine"] == metrics.json()["machine"]
            assert "measured_at" in live_metrics


def test_backup_job_create_update_delete():
    with TestClient(app) as client:
        created = client.post(
            "/api/backups",
            json={"name": "Test backup", "source": "/source", "destination": "/vault", "backup_type": "Full Backup", "schedule": "Weekly"},
        )
        assert created.status_code == 201
        job_id = created.json()["id"]
        updated = client.put(
            f"/api/backups/{job_id}",
            json={"name": "Updated test backup", "source": "/source2", "destination": "/vault2", "backup_type": "Incremental", "schedule": "Daily"},
        )
        assert updated.status_code == 200 and updated.json()["name"] == "Updated test backup"
        assert client.delete(f"/api/backups/{job_id}").status_code == 204


def test_prediction_and_evaluation_metrics():
    with TestClient(app) as client:
        result = client.post(
            "/api/predictions/predict",
            json={
                "job_name": "Analytics Warehouse",
                "storage_percent": 8,
                "previous_failures": 2,
                "backup_size_gb": 50,
                "duration_minutes": 40,
                "network_performance": 40,
                "cpu_utilization": 45,
                "memory_utilization": 55,
            },
        )
        assert result.status_code == 200
        assert result.json()["category"] == "High"
        metrics = client.get("/api/predictions/metrics").json()
        assert metrics["training_records"] > 0
        assert {"accuracy", "precision", "recall", "f1", "confusion_matrix"} <= metrics.keys()


def test_log_parser_and_upload():
    parsed = parse_log_line("Job: DB-Backup Status: FAILED Error: Disk Full", "fallback")
    assert parsed == {"job_name": "DB-Backup", "level": "ERROR", "message": "Disk Full"}
    with TestClient(app) as client:
        response = client.post(
            "/api/logs/upload",
            files={"file": ("sample.log", b"Job: DB-Backup Status: FAILED Error: Disk Full", "text/plain")},
        )
        assert response.status_code == 201
        assert response.json()["logs"][0]["job"] == "DB-Backup"


def test_integrity_recovery_and_viewer_role():
    with TestClient(app) as client:
        matching = client.post(
            "/api/integrity/verify",
            files={
                "original": ("original.txt", b"same bytes", "text/plain"),
                "backup": ("backup.txt", b"same bytes", "text/plain"),
            },
        )
        assert matching.status_code == 200 and matching.json()["match"]
        recovery = client.post(
            "/api/recovery/test",
            files={"file": ("sample.txt", b"recoverable", "text/plain")},
        )
        assert recovery.status_code == 200 and recovery.json()["restored"] == 1
        recommendation = client.get("/api/recommendations").json()[0]
        updated = client.patch(
            f"/api/recommendations/{recommendation['id']}",
            json={"status": "Approved"},
        )
        assert updated.status_code == 200 and updated.json()["status"] == "Approved"
        viewer = client.post(
            "/api/auth/login",
            json={"username": "viewer", "password": "Viewer123!"},
        ).json()
        denied = client.post(
            "/api/backups",
            json={"name": "Viewer job", "source": "/source", "destination": "/backup"},
            headers={"Authorization": f"Bearer {viewer['access_token']}"},
        )
        assert denied.status_code == 403


def test_registration_login_and_viewer_permissions():
    with TestClient(app) as client:
        suffix = uuid4().hex[:12]
        payload = {
            "name": "New Workspace User",
            "email": f"new.{suffix}@example.com",
            "username": f"new_{suffix}",
            "password": "secure-test-password",
        }
        registered = client.post("/api/auth/register", json=payload)
        assert registered.status_code == 201
        account = registered.json()
        assert account["role"] == "viewer"
        assert account["username"] == payload["username"]
        assert account["access_token"]

        duplicate = client.post("/api/auth/register", json=payload)
        assert duplicate.status_code == 409

        logged_in = client.post(
            "/api/auth/login",
            json={"username": payload["username"], "password": payload["password"]},
        )
        assert logged_in.status_code == 200
        assert logged_in.json()["role"] == "viewer"

        denied = client.post(
            "/api/backups",
            json={"name": "Viewer job", "source": "/source", "destination": "/backup"},
            headers={"Authorization": f"Bearer {logged_in.json()['access_token']}"},
        )
        assert denied.status_code == 403


def test_registration_validates_password_and_email():
    with TestClient(app) as client:
        payload = {
            "name": "Invalid User",
            "email": "not-an-email",
            "username": "invalid_user",
            "password": "short",
        }
        response = client.post("/api/auth/register", json=payload)
        assert response.status_code == 422


def test_recovery_objectives_admin_workflow():
    with TestClient(app) as client:
        job = client.post("/api/backups", json={"name": f"Objective test {uuid4()}", "source": "sample", "destination": "local"}).json()
        root = "/api/recovery/objectives"
        path = f"{root}/{job['id']}"
        targets = {"rpo_target_minutes": 1440, "rto_target_minutes": 240}
        assert client.put(path, json=targets).status_code == 401

        def sign_in(username, password):
            response = client.post("/api/auth/login", json={"username": username, "password": password})
            assert response.status_code == 200
            return {"Authorization": "Bearer " + response.json()["access_token"]}

        viewer = sign_in("viewer", "Viewer123!")
        admin = sign_in("admin", "BackupGuard123!")
        assert client.get(root, headers=viewer).status_code == 200
        assert client.put(path, headers=viewer, json=targets).status_code == 403
        assert client.delete(path, headers=viewer).status_code == 403
        assert client.put(path, headers=admin, json={**targets, "rpo_target_minutes": -1}).status_code == 422
        assert client.put(path, headers=admin, json={**targets, "rto_target_minutes": 1.5}).status_code == 422
        assert client.put(root + "/missing", headers=admin, json=targets).status_code == 404
        assert client.get(root).status_code == 200

        response = client.put(path, headers=admin, json=targets)
        assert response.status_code == 200
        assert response.json()["actual_rpo_minutes"] is None
        assert response.json()["actual_rto_minutes"] is None
        assert response.json()["sample_restore_ms"] is None
        assert client.put(path, headers=admin, json={**targets, "rpo_target_minutes": 60}).status_code == 200
        matches = [r for r in client.get(root).json()["records"] if r["job_id"] == job["id"]]
        assert len(matches) == 1 and matches[0]["rpo_target_minutes"] == 60

        sample = ("test-sample.txt", b"verified sample", "text/plain")
        assert client.post(path + "/sample", headers=viewer, files={"file": sample}).status_code == 403
        assert client.post(path + "/sample", headers=admin, files={"file": ("empty", b"")}).status_code == 422
        assert client.post(path + "/sample", headers=admin, files={"file": ("big", b"a" * (5 * 1024 * 1024 + 1))}).status_code == 413
        result = client.post(path + "/sample", headers=admin, files={"file": sample})
        assert result.status_code == 200
        assert result.json()["sample_restore_ms"] >= 0
        assert result.json()["sample_snapshot_at"]
        assert result.json()["actual_rto_minutes"] is None
        after = next(r for r in client.get(root).json()["records"] if r["job_id"] == job["id"])
        assert after["sample_restore_ms"] == result.json()["sample_restore_ms"]

        assert client.delete(path, headers=admin).status_code == 204
        assert all(r["job_id"] != job["id"] for r in client.get(root).json()["records"])
        assert any(r["id"] == job["id"] for r in client.get("/api/backups").json())
        assert client.put(path, headers=admin, json=targets).status_code == 200
        assert client.delete(f"/api/backups/{job['id']}", headers=admin).status_code == 204
        assert all(r["job_id"] != job["id"] for r in client.get(root).json()["records"])
