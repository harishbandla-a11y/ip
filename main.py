import asyncio
import base64
import hashlib
import hmac
import json
import logging
import os
import platform
import re
import secrets
import shutil
import tempfile
import threading
import time
from contextlib import asynccontextmanager
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Literal, Optional

import numpy as np
import psutil
from fastapi import Depends, FastAPI, File, Header, HTTPException, UploadFile, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field, field_validator
from sqlalchemy import DateTime, Float, ForeignKey, Integer, String, Text, create_engine, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, sessionmaker
from sklearn.ensemble import RandomForestClassifier
from sklearn.metrics import accuracy_score, confusion_matrix, f1_score, precision_score, recall_score
from sklearn.model_selection import train_test_split

logging.basicConfig(level=os.getenv("LOG_LEVEL", "INFO"))
logger = logging.getLogger("backupguard")

DATABASE_URL = os.getenv("DATABASE_URL", "sqlite:///./backupguard.db")
JWT_SECRET = os.getenv("JWT_SECRET") or secrets.token_bytes(32)
engine = create_engine(
    DATABASE_URL,
    connect_args={"check_same_thread": False} if DATABASE_URL.startswith("sqlite") else {},
)
SessionLocal = sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)


class Base(DeclarativeBase):
    pass


class BackupJob(Base):
    __tablename__ = "backup_jobs"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    external_id: Mapped[str] = mapped_column(String(32), unique=True, index=True)
    name: Mapped[str] = mapped_column(String(160), index=True)
    source: Mapped[str] = mapped_column(String(500))
    destination: Mapped[str] = mapped_column(String(500))
    backup_type: Mapped[str] = mapped_column(String(32), default="Full Backup")
    schedule: Mapped[str] = mapped_column(String(32), default="Daily")
    status: Mapped[str] = mapped_column(String(24), default="Scheduled")
    storage_percent: Mapped[float] = mapped_column(Float, default=50)
    previous_failures: Mapped[int] = mapped_column(Integer, default=0)
    backup_size_gb: Mapped[float] = mapped_column(Float, default=0)
    duration_minutes: Mapped[float] = mapped_column(Float, default=0)
    risk_score: Mapped[int] = mapped_column(Integer, default=0)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc), onupdate=lambda: datetime.now(timezone.utc))


class RecoveryObjective(Base):
    __tablename__ = "recovery_objectives"
    job_id: Mapped[int] = mapped_column(ForeignKey("backup_jobs.id", ondelete="CASCADE"), primary_key=True)
    rpo_target_minutes: Mapped[int] = mapped_column(Integer)
    rto_target_minutes: Mapped[int] = mapped_column(Integer)
    sample_snapshot_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True))
    sample_restore_ms: Mapped[Optional[float]] = mapped_column(Float)


class BackupLog(Base):
    __tablename__ = "backup_logs"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    job_name: Mapped[str] = mapped_column(String(160), index=True)
    level: Mapped[str] = mapped_column(String(16), default="INFO")
    message: Mapped[str] = mapped_column(Text)
    event_time: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc), index=True)
    source_file: Mapped[Optional[str]] = mapped_column(String(255), nullable=True)


class Prediction(Base):
    __tablename__ = "predictions"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    job_name: Mapped[str] = mapped_column(String(160), index=True)
    risk: Mapped[int] = mapped_column(Integer)
    category: Mapped[str] = mapped_column(String(16))
    explanation: Mapped[str] = mapped_column(Text)
    features_json: Mapped[str] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc), index=True)


class Recommendation(Base):
    __tablename__ = "recommendations"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    title: Mapped[str] = mapped_column(String(200))
    description: Mapped[str] = mapped_column(Text)
    priority: Mapped[str] = mapped_column(String(24))
    status: Mapped[str] = mapped_column(String(32), default="Needs review")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))


class IntegrityResult(Base):
    __tablename__ = "integrity_results"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    original_hash: Mapped[str] = mapped_column(String(64))
    backup_hash: Mapped[str] = mapped_column(String(64))
    matches: Mapped[bool] = mapped_column(default=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))


class RecoveryTest(Base):
    __tablename__ = "recovery_tests"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    filename: Mapped[str] = mapped_column(String(255))
    status: Mapped[str] = mapped_column(String(32))
    files_tested: Mapped[int] = mapped_column(Integer, default=1)
    restored: Mapped[int] = mapped_column(Integer, default=0)
    failed: Mapped[int] = mapped_column(Integer, default=0)
    duration_ms: Mapped[int] = mapped_column(Integer, default=0)
    message: Mapped[str] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))


class StorageHistory(Base):
    __tablename__ = "storage_history"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    destination: Mapped[str] = mapped_column(String(255))
    used_percent: Mapped[float] = mapped_column(Float)
    measured_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc), index=True)


class User(Base):
    __tablename__ = "users"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    username: Mapped[str] = mapped_column(String(32), unique=True, index=True)
    email: Mapped[str] = mapped_column(String(254), unique=True, index=True)
    display_name: Mapped[str] = mapped_column(String(120))
    password_hash: Mapped[str] = mapped_column(String(256))
    role: Mapped[str] = mapped_column(String(16), default="viewer")


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


def generate_model():
    rng = np.random.RandomState(42)
    features = rng.uniform(0, 100, size=(1400, 7))
    features[:, 1] = rng.randint(0, 5, size=len(features))
    features[:, 2] = rng.uniform(1, 500, size=len(features))
    features[:, 3] = rng.uniform(2, 240, size=len(features))
    storage, failures, size, duration, network, cpu, memory = features.T
    risk_signal = (100 - storage) * 0.39 + failures * 11 + np.minimum(size / 4, 17) + np.minimum(duration / 5, 14) + (100 - network) * 0.2 + cpu * 0.07 + memory * 0.07 - 14
    labels = (risk_signal >= 47).astype(int)
    x_train, x_test, y_train, y_test = train_test_split(features, labels, test_size=0.25, random_state=17, stratify=labels)
    model = RandomForestClassifier(n_estimators=160, max_depth=9, min_samples_leaf=3, class_weight="balanced", random_state=42, n_jobs=1)
    model.fit(x_train, y_train)
    predicted = model.predict(x_test)
    metrics = {
        "accuracy": round(float(accuracy_score(y_test, predicted)), 4),
        "precision": round(float(precision_score(y_test, predicted, zero_division=0)), 4),
        "recall": round(float(recall_score(y_test, predicted, zero_division=0)), 4),
        "f1": round(float(f1_score(y_test, predicted, zero_division=0)), 4),
        "confusion_matrix": confusion_matrix(y_test, predicted, labels=[0, 1]).tolist(),
        "training_records": int(len(x_train)),
        "test_records": int(len(x_test)),
    }
    return model, metrics


MODEL, MODEL_METRICS = generate_model()
FEATURES = ["storage_percent", "previous_failures", "backup_size_gb", "duration_minutes", "network_performance", "cpu_utilization", "memory_utilization"]
MAX_UPLOAD_BYTES = 5 * 1024 * 1024

@asynccontextmanager
async def lifespan(_: FastAPI):
    initialize_database()
    yield


app = FastAPI(title="BackupGuard AI API", version="1.0.0", lifespan=lifespan)
origins = os.getenv("CORS_ORIGINS", "http://localhost:3000,http://127.0.0.1:3000").split(",")
app.add_middleware(CORSMiddleware, allow_origins=[origin.strip() for origin in origins], allow_credentials=True, allow_methods=["*"], allow_headers=["*"])
_network_previous = psutil.net_io_counters()
_network_previous_at = time.monotonic()
_network_previous_rates = (0.0, 0.0)
_network_lock = threading.Lock()
_websocket_tickets = {}


def collect_system_metrics():
    global _network_previous, _network_previous_at, _network_previous_rates
    with _network_lock:
        network = psutil.net_io_counters()
        now = time.monotonic()
        elapsed = now - _network_previous_at
        if elapsed >= 1:
            _network_previous_rates = (
                max(0, network.bytes_sent - _network_previous.bytes_sent) / elapsed / 1024,
                max(0, network.bytes_recv - _network_previous.bytes_recv) / elapsed / 1024,
            )
            _network_previous = network
            _network_previous_at = now
        network_sent_kbps, network_received_kbps = _network_previous_rates

    memory = psutil.virtual_memory()
    disk = psutil.disk_usage(os.path.abspath(os.sep))
    cpu_percent = psutil.cpu_percent(interval=0.1)
    violations = []
    if cpu_percent >= 90:
        violations.append("CPU utilization is above 90%.")
    if memory.percent >= 90:
        violations.append("Memory utilization is above 90%.")
    if disk.percent >= 90:
        violations.append("Monitored disk usage is above 90%.")

    return {
        "machine": platform.node() or "Unknown host",
        "platform": platform.platform(),
        "cpu_percent": round(cpu_percent, 1),
        "memory_percent": round(memory.percent, 1),
        "memory_used_bytes": memory.used,
        "memory_total_bytes": memory.total,
        "disk_percent": round(disk.percent, 1),
        "disk_used_bytes": disk.used,
        "disk_total_bytes": disk.total,
        "disk_free_bytes": disk.free,
        "network_sent_kbps": round(network_sent_kbps, 2),
        "network_received_kbps": round(network_received_kbps, 2),
        "threshold_violations": violations,
        "measured_at": datetime.now(timezone.utc).isoformat(),
    }


class BackupCreate(BaseModel):
    name: str = Field(min_length=1, max_length=160)
    source: str = Field(min_length=1, max_length=500)
    destination: str = Field(min_length=1, max_length=500)
    backup_type: str = Field(default="Full Backup", max_length=32)
    schedule: str = Field(default="Daily", max_length=32)


class RegistrationPayload(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    email: str = Field(min_length=3, max_length=254)
    username: str = Field(min_length=3, max_length=32, pattern=r"^[A-Za-z0-9_.-]+$")
    password: str = Field(min_length=8, max_length=256)

    @field_validator("name", "email", "username")
    @classmethod
    def strip_fields(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("This field cannot be blank.")
        return cleaned

    @field_validator("email")
    @classmethod
    def validate_email(cls, value: str) -> str:
        if not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", value):
            raise ValueError("Enter a valid email address.")
        return value.lower()


class PredictionInput(BaseModel):
    job_name: str = Field(default="On-demand assessment", max_length=160)
    storage_percent: float = Field(ge=0, le=100)
    previous_failures: int = Field(ge=0, le=50)
    backup_size_gb: float = Field(ge=0, le=100000)
    duration_minutes: float = Field(ge=0, le=10000)
    network_performance: float = Field(ge=0, le=100)
    cpu_utilization: float = Field(ge=0, le=100)
    memory_utilization: float = Field(ge=0, le=100)


class RecoveryTargets(BaseModel):
    rpo_target_minutes: int = Field(strict=True, ge=0, le=525600)
    rto_target_minutes: int = Field(strict=True, ge=0, le=525600)


class RecommendationUpdate(BaseModel):
    status: Literal["Needs review", "Approved", "Dismissed"]


def serialize_job(job: BackupJob):
    return {
        "id": job.external_id, "name": job.name, "source": job.source, "destination": job.destination,
        "type": job.backup_type, "schedule": job.schedule, "status": job.status, "storage": job.storage_percent,
        "failures": job.previous_failures, "risk": job.risk_score, "size": f"{job.backup_size_gb:g} GB" if job.backup_size_gb else "—",
        "duration": f"{job.duration_minutes:g} min" if job.duration_minutes else "—",
        "time": job.updated_at.isoformat() if job.updated_at else None,
    }


def serialize_log(log: BackupLog):
    return {"id": f"LOG-{log.id:05d}", "job": log.job_name, "time": log.event_time.isoformat(), "level": log.level, "message": log.message}


def parse_log_line(line: str, fallback_job: str):
    def field(name):
        match = re.search(
            rf"(?:^|[,;\s]){name}\s*[:=]\s*(?:\"([^\"]*)\"|(.+?))"
            r"(?=\s+(?:job|size|duration|status|error|message|timestamp)\s*[:=]|[,;]|$)",
            line,
            re.IGNORECASE,
        )
        return (match.group(1) or match.group(2)).strip() if match else None
    status = (field("status") or "").upper()
    message = field("error") or field("message") or line.strip()
    level = "ERROR" if any(word in f"{status} {message}".lower() for word in ("fail", "error", "disk full")) else ("WARN" if "warn" in line.lower() else "INFO")
    return {"job_name": field("job") or fallback_job, "level": level, "message": message}


def hash_stream(file: UploadFile):
    digest = hashlib.sha256()
    size = 0
    while True:
        chunk = file.file.read(64 * 1024)
        if not chunk:
            break
        size += len(chunk)
        if size > MAX_UPLOAD_BYTES:
            raise HTTPException(status_code=413, detail="File exceeds the 5 MB limit.")
        digest.update(chunk)
    return digest.hexdigest(), size


def encode_token(payload: dict):
    secret = JWT_SECRET.encode() if isinstance(JWT_SECRET, str) else JWT_SECRET
    body = base64.urlsafe_b64encode(json.dumps(payload, separators=(",", ":")).encode()).rstrip(b"=")
    signature = hmac.new(secret, body, hashlib.sha256).digest()
    return body.decode() + "." + base64.urlsafe_b64encode(signature).rstrip(b"=").decode()


def decode_token(token: str):
    try:
        body, signature = token.split(".", 1)
        secret = JWT_SECRET.encode() if isinstance(JWT_SECRET, str) else JWT_SECRET
        expected = base64.urlsafe_b64encode(hmac.new(secret, body.encode(), hashlib.sha256).digest()).rstrip(b"=").decode()
        if not hmac.compare_digest(signature, expected):
            raise ValueError("Invalid signature")
        payload = json.loads(base64.urlsafe_b64decode(body + "=" * (-len(body) % 4)))
        if payload["exp"] < datetime.now(timezone.utc).timestamp():
            raise ValueError("Expired token")
        return payload
    except (ValueError, KeyError, json.JSONDecodeError) as error:
        raise HTTPException(status_code=401, detail="Invalid or expired access token.") from error


def current_user(authorization: Optional[str] = Header(default=None)):
    if not authorization:
        if os.getenv("AUTH_REQUIRED", "false").lower() == "true":
            raise HTTPException(status_code=401, detail="Bearer token required.")
        return {"username": "local-demo", "role": "admin"}
    scheme, _, token = authorization.partition(" ")
    if scheme.lower() != "bearer" or not token:
        raise HTTPException(status_code=401, detail="Use a Bearer access token.")
    return decode_token(token)


def admin_user(user=Depends(current_user)):
    if user.get("role") != "admin":
        raise HTTPException(status_code=403, detail="Administrator role required.")
    return user


def recovery_admin(authorization: Optional[str] = Header(default=None), user=Depends(admin_user)):
    # Do not inherit the legacy anonymous local-demo write bypass for this feature.
    if not authorization:
        raise HTTPException(status_code=401, detail="Sign in as an administrator to change recovery objectives.")
    return user


def initialize_database():
    Base.metadata.create_all(bind=engine)
    if os.getenv("DEMO_DATA", "true").lower() != "true":
        logger.info("Demo data seeding is disabled")
        return
    with SessionLocal() as db:
        if db.scalar(select(BackupJob.id).limit(1)) is None:
            sample = [
                ("BK-1048", "Production Database", "/srv/postgres/prod", "s3://vault-prod/database", "Full Backup", "Success", 74, 0, 128.4, 38.2, 8),
                ("BK-1047", "Customer Files", "/srv/files/customers", "s3://vault-prod/files", "Incremental", "Success", 61, 0, 42.8, 22.1, 18),
                ("BK-1046", "Analytics Warehouse", "/data/warehouse", "nas-02:/backups", "Differential", "Failed", 8, 2, 86.1, 0, 92),
                ("BK-1045", "Application Config", "/etc/apps", "s3://vault-prod/config", "Incremental", "Success", 82, 0, 2.3, 4.7, 12),
                ("BK-1044", "Finance SQL", "/srv/sql/finance", "s3://vault-prod/finance", "Full Backup", "Warning", 28, 1, 214.7, 72, 64),
            ]
            for record in sample:
                db.add(BackupJob(external_id=record[0], name=record[1], source=record[2], destination=record[3], backup_type=record[4], status=record[5], storage_percent=record[6], previous_failures=record[7], backup_size_gb=record[8], duration_minutes=record[9], risk_score=record[10]))
            db.add_all([
                BackupLog(job_name="Production Database", level="INFO", message="Backup completed. 128.4 GB written in 38m 12s."),
                BackupLog(job_name="Analytics Warehouse", level="ERROR", message="Disk full: only 8% destination storage available."),
                BackupLog(job_name="Finance SQL", level="WARN", message="Transfer throughput 34% below the 30-day average."),
            ])
            db.add_all([
                Recommendation(title="Increase destination capacity", description="Analytics Warehouse destination is at 8% free space. Review archive retention and expand the NAS volume.", priority="Critical"),
                Recommendation(title="Investigate transfer throughput", description="Finance SQL has seen below-baseline network throughput in its latest run.", priority="High"),
            ])
            db.add(StorageHistory(destination="s3://vault-prod", used_percent=68.4))
            db.commit()
    logger.info("BackupGuard API ready; database=%s", DATABASE_URL.split("@")[-1])


@app.get("/api/health")
def health(db=Depends(get_db)):
    db.execute(select(BackupJob.id).limit(1))
    return {
        "status": "ok",
        "model": "random_forest",
        "data_mode": "demo" if os.getenv("DEMO_DATA", "true").lower() == "true" else "database",
        "timestamp": datetime.now(timezone.utc).isoformat(),
    }


@app.get("/api/monitoring/system")
def system_monitoring(user=Depends(current_user)):
    return collect_system_metrics()


@app.post("/api/monitoring/ws-ticket")
def create_monitoring_ticket(user=Depends(current_user)):
    now = time.monotonic()
    expired = [ticket for ticket, expires_at in _websocket_tickets.items() if expires_at <= now]
    for ticket in expired:
        _websocket_tickets.pop(ticket, None)
    ticket = secrets.token_urlsafe(24)
    _websocket_tickets[ticket] = now + 30
    return {"ticket": ticket}


@app.websocket("/api/monitoring/ws")
async def system_monitoring_stream(websocket: WebSocket):
    ticket = websocket.query_params.get("ticket")
    expires_at = _websocket_tickets.pop(ticket, None) if ticket else None
    if not expires_at or expires_at <= time.monotonic():
        await websocket.close(code=4401, reason="Authentication required.")
        return

    await websocket.accept()
    try:
        while True:
            await websocket.send_json(await asyncio.to_thread(collect_system_metrics))
            await asyncio.sleep(3)
    except WebSocketDisconnect:
        logger.info("System monitoring client disconnected")


def hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    digest = hashlib.pbkdf2_hmac("sha256", password.encode(), salt, 310_000)
    return f"pbkdf2_sha256${base64.urlsafe_b64encode(salt).decode()}${base64.urlsafe_b64encode(digest).decode()}"


def verify_password(password: str, stored_hash: str) -> bool:
    try:
        algorithm, salt_value, digest_value = stored_hash.split("$", 2)
        if algorithm != "pbkdf2_sha256":
            return False
        salt = base64.urlsafe_b64decode(salt_value)
        expected = base64.urlsafe_b64decode(digest_value)
        actual = hashlib.pbkdf2_hmac("sha256", password.encode(), salt, 310_000)
        return hmac.compare_digest(actual, expected)
    except (ValueError, TypeError):
        return False


def create_access_token(username: str, role: str):
    payload = {"sub": username, "role": role, "exp": (datetime.now(timezone.utc) + timedelta(hours=8)).timestamp()}
    return {"access_token": encode_token(payload), "token_type": "bearer", "role": role}


@app.post("/api/auth/register", status_code=201)
def register(payload: RegistrationPayload, db=Depends(get_db)):
    existing = db.scalar(select(User).where(or_(User.username == payload.username, User.email == payload.email)))
    if existing:
        raise HTTPException(status_code=409, detail="An account with that username or email already exists.")
    user = User(
        username=payload.username,
        email=payload.email,
        display_name=payload.name,
        password_hash=hash_password(payload.password),
        role="viewer",
    )
    db.add(user)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=409, detail="An account with that username or email already exists.")
    return {**create_access_token(user.username, user.role), "username": user.username, "name": user.display_name}


@app.post("/api/auth/login")
def login(credentials: dict, db=Depends(get_db)):
    username = str(credentials.get("username", ""))
    password = str(credentials.get("password", ""))
    users = {"admin": ("BackupGuard123!", "admin"), "viewer": ("Viewer123!", "viewer")}
    expected = users.get(username)
    registered_user = db.scalar(select(User).where(User.username == username))
    if expected and hmac.compare_digest(password, expected[0]):
        return create_access_token(username, expected[1])
    if registered_user and verify_password(password, registered_user.password_hash):
        return create_access_token(registered_user.username, registered_user.role)
    else:
        raise HTTPException(status_code=401, detail="Incorrect username or password.")


@app.get("/api/auth/me")
def me(user=Depends(current_user)):
    return {"username": user.get("sub", user.get("username")), "role": user.get("role")}


@app.get("/api/dashboard/summary")
def dashboard_summary(db=Depends(get_db), user=Depends(current_user)):
    jobs = db.scalars(select(BackupJob)).all()
    successful = sum(job.status.lower() == "success" for job in jobs)
    failed = sum(job.status.lower() == "failed" for job in jobs)
    completed = sum(job.status.lower() in {"success", "failed", "warning"} for job in jobs)
    durations = [job.duration_minutes for job in jobs if job.duration_minutes > 0]
    return {
        "data_source": "database",
        "total_jobs": len(jobs),
        "successful": successful,
        "failed": failed,
        "running": sum(job.status.lower() == "running" for job in jobs),
        "pending": sum(job.status.lower() == "pending" for job in jobs),
        "scheduled": sum(job.status.lower() == "scheduled" for job in jobs),
        "high_risk": sum(job.risk_score >= 71 for job in jobs),
        "success_rate": round(successful * 100 / completed, 1) if completed else 0,
        "average_duration_minutes": round(sum(durations) / len(durations), 1) if durations else None,
        "recorded_backup_size_gb": round(sum(job.backup_size_gb for job in jobs), 2),
        "jobs": [serialize_job(job) for job in jobs],
    }


@app.get("/api/backups")
def list_backups(db=Depends(get_db), user=Depends(current_user)):
    return [serialize_job(job) for job in db.scalars(select(BackupJob).order_by(BackupJob.created_at.desc())).all()]


@app.post("/api/backups", status_code=201)
def create_backup(payload: BackupCreate, db=Depends(get_db), user=Depends(admin_user)):
    job = BackupJob(external_id=f"BK-{secrets.randbelow(9000) + 1000}", name=payload.name.strip(), source=payload.source.strip(), destination=payload.destination.strip(), backup_type=payload.backup_type, schedule=payload.schedule)
    db.add(job)
    db.commit()
    db.refresh(job)
    logger.info("Backup job created id=%s", job.external_id)
    return serialize_job(job)


@app.put("/api/backups/{external_id}")
def update_backup(external_id: str, payload: BackupCreate, db=Depends(get_db), user=Depends(admin_user)):
    job = db.scalar(select(BackupJob).where(BackupJob.external_id == external_id))
    if not job:
        raise HTTPException(status_code=404, detail="Backup job not found.")
    job.name = payload.name.strip()
    job.source = payload.source.strip()
    job.destination = payload.destination.strip()
    job.backup_type = payload.backup_type
    job.schedule = payload.schedule
    db.commit()
    db.refresh(job)
    logger.info("Backup job updated id=%s", job.external_id)
    return serialize_job(job)


@app.delete("/api/backups/{external_id}", status_code=204)
def delete_backup(external_id: str, db=Depends(get_db), user=Depends(admin_user)):
    job = db.scalar(select(BackupJob).where(BackupJob.external_id == external_id))
    if not job:
        raise HTTPException(status_code=404, detail="Backup job not found.")
    objective = db.get(RecoveryObjective, job.id)
    if objective:
        db.delete(objective)
        db.flush()
    db.delete(job)
    db.commit()
    return None


@app.get("/api/logs")
def list_logs(db=Depends(get_db), user=Depends(current_user)):
    return [serialize_log(entry) for entry in db.scalars(select(BackupLog).order_by(BackupLog.event_time.desc()).limit(500)).all()]


@app.post("/api/logs/upload", status_code=201)
async def upload_logs(file: UploadFile = File(...), db=Depends(get_db), user=Depends(admin_user)):
    if Path(file.filename or "").suffix.lower() not in {".log", ".txt", ".csv"}:
        raise HTTPException(status_code=415, detail="Upload a .log, .txt, or .csv file.")
    raw = await file.read(MAX_UPLOAD_BYTES + 1)
    if len(raw) > MAX_UPLOAD_BYTES:
        raise HTTPException(status_code=413, detail="File exceeds the 5 MB limit.")
    try:
        text = raw.decode("utf-8-sig")
    except UnicodeDecodeError as error:
        raise HTTPException(status_code=400, detail="Log file must be UTF-8 encoded text.") from error
    fallback = Path(file.filename).stem[:160] or "Uploaded log"
    entries = [parse_log_line(line, fallback) for line in text.splitlines() if line.strip()]
    if not entries:
        raise HTTPException(status_code=400, detail="No readable log entries found.")
    db.add_all([BackupLog(**entry, source_file=Path(file.filename).name[:255]) for entry in entries])
    db.commit()
    return {"imported": len(entries), "logs": [serialize_log(entry) for entry in db.scalars(select(BackupLog).order_by(BackupLog.id.desc()).limit(len(entries))).all()]}


@app.post("/api/predictions/predict")
def predict(payload: PredictionInput, db=Depends(get_db), user=Depends(current_user)):
    values = [getattr(payload, name) for name in FEATURES]
    probability = float(MODEL.predict_proba([values])[0][1])
    risk = int(round(probability * 100))
    category = "High" if risk > 70 else ("Medium" if risk > 30 else "Low")
    contributions = dict(zip(FEATURES, MODEL.feature_importances_ * np.asarray(values)))
    highest = sorted(contributions, key=lambda key: abs(contributions[key]), reverse=True)[:2]
    labels = {"storage_percent": "available storage", "previous_failures": "previous failed runs", "backup_size_gb": "backup size", "duration_minutes": "backup duration", "network_performance": "network performance", "cpu_utilization": "CPU utilization", "memory_utilization": "memory utilization"}
    explanation = "Model-inferred risk factors: " + " and ".join(labels[key] for key in highest) + ". These are indicators, not confirmed causes."
    record = Prediction(job_name=payload.job_name, risk=risk, category=category, explanation=explanation, features_json=payload.model_dump_json())
    db.add(record)
    db.commit()
    logger.info("Prediction completed job=%s risk=%d", payload.job_name, risk)
    return {"risk": risk, "category": category, "explanation": explanation, "model_name": "Random Forest · 1,400 reproducible synthetic historical records", "model_version": "1.0", "features": [{"name": labels[key], "importance": round(float(MODEL.feature_importances_[FEATURES.index(key)]), 4)} for key in highest]}


@app.get("/api/predictions/history")
def prediction_history(db=Depends(get_db), user=Depends(current_user)):
    return [{"job": row.job_name, "risk": row.risk, "category": row.category, "reason": row.explanation, "time": row.created_at.isoformat()} for row in db.scalars(select(Prediction).order_by(Prediction.created_at.desc()).limit(100)).all()]


@app.get("/api/predictions/metrics")
def prediction_metrics(user=Depends(current_user)):
    return {"model": "RandomForestClassifier", "version": "1.0", **MODEL_METRICS}


@app.get("/api/recommendations")
def recommendations(db=Depends(get_db), user=Depends(current_user)):
    return [{"id": row.id, "title": row.title, "description": row.description, "priority": row.priority, "status": row.status} for row in db.scalars(select(Recommendation).order_by(Recommendation.created_at.desc())).all()]


@app.patch("/api/recommendations/{recommendation_id}")
def update_recommendation(recommendation_id: int, payload: RecommendationUpdate, db=Depends(get_db), user=Depends(admin_user)):
    recommendation = db.get(Recommendation, recommendation_id)
    if not recommendation:
        raise HTTPException(status_code=404, detail="Recommendation not found.")
    recommendation.status = payload.status
    db.commit()
    db.refresh(recommendation)
    return {"id": recommendation.id, "title": recommendation.title, "description": recommendation.description, "priority": recommendation.priority, "status": recommendation.status}


@app.post("/api/integrity/verify")
def verify_integrity(original: UploadFile = File(...), backup: UploadFile = File(...), db=Depends(get_db), user=Depends(admin_user)):
    original_hash, _ = hash_stream(original)
    backup_hash, _ = hash_stream(backup)
    result = IntegrityResult(original_hash=original_hash, backup_hash=backup_hash, matches=hmac.compare_digest(original_hash, backup_hash))
    db.add(result)
    db.commit()
    logger.info("Integrity verification completed matches=%s", result.matches)
    return {"original_hash": original_hash, "backup_hash": backup_hash, "match": result.matches, "status": "Integrity verified" if result.matches else "Integrity mismatch"}


@app.get("/api/integrity/history")
def integrity_history(db=Depends(get_db), user=Depends(current_user)):
    return [{"original_hash": item.original_hash, "backup_hash": item.backup_hash, "match": item.matches, "time": item.created_at.isoformat()} for item in db.scalars(select(IntegrityResult).order_by(IntegrityResult.created_at.desc()).limit(100)).all()]


@app.post("/api/recovery/test")
async def recovery_test(file: UploadFile = File(...), db=Depends(get_db), user=Depends(admin_user)):
    started = datetime.now(timezone.utc)
    if not file.filename or Path(file.filename).name != file.filename:
        raise HTTPException(status_code=400, detail="Invalid sample filename.")
    content = await file.read(MAX_UPLOAD_BYTES + 1)
    if len(content) > MAX_UPLOAD_BYTES:
        raise HTTPException(status_code=413, detail="Sample exceeds the 5 MB limit.")
    duration = 0
    try:
        with tempfile.TemporaryDirectory(prefix="backupguard-restore-") as directory:
            sample = Path(directory) / Path(file.filename).name
            sample.write_bytes(content)
            with sample.open("rb") as restored:
                readable = restored.read(1) == content[:1] and sample.stat().st_size == len(content)
            duration = int((datetime.now(timezone.utc) - started).total_seconds() * 1000)
            status = "Recovery ready" if readable else "Test failed"
            message = "Readable sample verified in an isolated temporary directory. No production files were changed." if readable else "Restored sample failed the readability check."
    except OSError as error:
        status, message, readable = "Test failed", f"Isolated sample restore failed: {error}", False
    row = RecoveryTest(filename=Path(file.filename).name, status=status, files_tested=1, restored=int(readable), failed=int(not readable), duration_ms=duration, message=message)
    db.add(row)
    db.commit()
    logger.info("Recovery sample test completed status=%s", status)
    return {"status": status, "files_tested": 1, "restored": int(readable), "failed": int(not readable), "duration_ms": duration, "message": message}


def objective_job(job_id, db):
    job = db.scalar(select(BackupJob).where(BackupJob.external_id == job_id))
    if job is None:
        raise HTTPException(status_code=404, detail="Backup job not found.")
    return job


def objective_record(row, job):
    snapshot = row.sample_snapshot_at
    if snapshot and snapshot.tzinfo is None:
        snapshot = snapshot.replace(tzinfo=timezone.utc)
    return {
        "job_id": job.external_id,
        "job_name": job.name,
        "rpo_target_minutes": row.rpo_target_minutes,
        "rto_target_minutes": row.rto_target_minutes,
        "actual_rpo_minutes": None,
        "actual_rto_minutes": None,
        "rpo_status": None,
        "sample_snapshot_at": snapshot.isoformat() if snapshot else None,
        "sample_restore_ms": row.sample_restore_ms,
    }


@app.get("/api/recovery/objectives")
def list_recovery_objectives(db=Depends(get_db), user=Depends(current_user)):
    jobs = db.scalars(select(BackupJob).order_by(BackupJob.name, BackupJob.id)).all()
    records = {row.job_id: row for row in db.scalars(select(RecoveryObjective)).all()}
    return {
        "jobs": [{"id": job.external_id, "name": job.name} for job in jobs],
        "records": [objective_record(records[job.id], job) for job in jobs if job.id in records],
    }


@app.put("/api/recovery/objectives/{job_id}")
def save_recovery_objectives(job_id: str, payload: RecoveryTargets, db=Depends(get_db), user=Depends(recovery_admin)):
    job = objective_job(job_id, db)
    row = db.get(RecoveryObjective, job.id)
    if row is None:
        row = RecoveryObjective(job_id=job.id)
        db.add(row)
    row.rpo_target_minutes = payload.rpo_target_minutes
    row.rto_target_minutes = payload.rto_target_minutes
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=409, detail="The configuration changed. Refresh and try again.")
    return objective_record(row, job)


@app.delete("/api/recovery/objectives/{job_id}", status_code=204)
def delete_recovery_objectives(job_id: str, db=Depends(get_db), user=Depends(recovery_admin)):
    job = objective_job(job_id, db)
    row = db.get(RecoveryObjective, job.id)
    if row is None:
        raise HTTPException(status_code=404, detail="Recovery objectives not found.")
    db.delete(row)
    db.commit()


@app.post("/api/recovery/objectives/{job_id}/sample")
def measure_recovery_sample(job_id: str, file: UploadFile = File(...), db=Depends(get_db), user=Depends(recovery_admin)):
    job = objective_job(job_id, db)
    row = db.get(RecoveryObjective, job.id)
    if row is None:
        raise HTTPException(status_code=404, detail="Save recovery targets before running a sample.")
    content = file.file.read(MAX_UPLOAD_BYTES + 1)
    if len(content) > MAX_UPLOAD_BYTES:
        raise HTTPException(status_code=413, detail="Sample exceeds the 5 MB limit.")
    if not content:
        raise HTTPException(status_code=422, detail="Choose a non-empty sample file.")
    try:
        with tempfile.TemporaryDirectory(prefix="backupguard-objectives-") as directory:
            root = Path(directory)
            source, backup, restored = (root / name for name in ("sample", "backup", "restored"))
            source.write_bytes(content)
            shutil.copyfile(source, backup)
            snapshot = datetime.now(timezone.utc)
            started = time.perf_counter()
            shutil.copyfile(backup, restored)
            if restored.read_bytes() != content:
                raise OSError("Sample verification failed.")
            duration_ms = round((time.perf_counter() - started) * 1000, 3)
    except OSError:
        logger.exception("Isolated recovery sample failed")
        raise HTTPException(status_code=500, detail="The isolated sample did not restore and verify.")
    row.sample_snapshot_at = snapshot
    row.sample_restore_ms = duration_ms
    db.commit()
    return objective_record(row, job)


@app.get("/api/reports/summary")
def report_summary(db=Depends(get_db), user=Depends(current_user)):
    summary = dashboard_summary(db, user)
    return {**summary, "predictions": prediction_history(db, user), "recommendations": recommendations(db, user), "integrity_results": integrity_history(db, user)}


@app.get("/api/storage/history")
def storage_history(db=Depends(get_db), user=Depends(current_user)):
    return [{"destination": row.destination, "used_percent": row.used_percent, "measured_at": row.measured_at.isoformat()} for row in db.scalars(select(StorageHistory).order_by(StorageHistory.measured_at.desc()).limit(365)).all()]
