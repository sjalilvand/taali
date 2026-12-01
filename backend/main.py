import hmac
import json
import os
from contextlib import asynccontextmanager
from datetime import date
from pathlib import Path
from typing import Annotated, Literal

from fastapi import Depends, FastAPI, File, Form, HTTPException, Request, Response, UploadFile
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from itsdangerous import BadSignature, URLSafeTimedSerializer
from pydantic import BaseModel, ConfigDict, Field, StringConstraints
from starlette.concurrency import run_in_threadpool
from starlette.datastructures import MutableHeaders

from .relevance import assess, document_text
from .storage import database, initialize, snapshot

LIMIT = 20 * 1024 * 1024
SESSION_SECONDS = 8 * 60 * 60
COOKIE = "taali_session"
EXTENSIONS = {".pdf", ".docx", ".xlsx", ".pptx", ".png", ".jpg", ".jpeg", ".txt", ".csv"}
Text = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=250)]
Percent = Annotated[int, Field(ge=0, le=100)]


@asynccontextmanager
async def lifespan(app):
    password = os.environ.get("TAALI_PASSWORD", "")
    secret = os.environ.get("TAALI_SESSION_KEY", "")
    if len(password) < 16 or len(secret) < 32:
        raise RuntimeError("Set TAALI_PASSWORD (16+ characters) and TAALI_SESSION_KEY (32+ characters).")
    app.state.password = password.encode()
    app.state.signer = URLSafeTimedSerializer(secret, salt="taali-session")
    app.state.secure = os.environ.get("TAALI_SECURE_COOKIE", "1") != "0"
    initialize()
    yield


class RequestLimits:
    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        request = Request(scope)
        if request.method in {"POST", "PUT"}:
            limit = LIMIT + 65536 if request.url.path.endswith("/evidence") else 65536
            length = request.headers.get("content-length")
            if length is None or not length.isascii() or not length.isdigit() or len(length) > 10:
                await Response(status_code=411)(scope, receive, send)
                return
            if int(length) > limit:
                await Response(status_code=413)(scope, receive, send)
                return

        async def send_headers(message):
            if message["type"] == "http.response.start":
                headers = MutableHeaders(scope=message)
                headers["X-Content-Type-Options"] = "nosniff"
                headers["X-Frame-Options"] = "DENY"
                if request.url.path.startswith("/api"):
                    headers["Cache-Control"] = "no-store"
            await send(message)

        await self.app(scope, receive, send_headers)


app = FastAPI(title="سامانه کنترل پروژه تعالی", lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None)
app.add_middleware(RequestLimits)


class Input(BaseModel):
    model_config = ConfigDict(extra="forbid")


class Login(Input):
    password: Annotated[str, Field(max_length=1024)]


class Project(Input):
    title: Text
    owner: Text
    criterion: int
    notes: Annotated[str, Field(max_length=4000)] = ""


class Task(Input):
    title: Text
    owner: Text
    weight: Annotated[int, Field(ge=1, le=100)] = 1
    due: date | None = None
    indicator: Text | None = None
    notes: Annotated[str, Field(max_length=4000)] = ""


class TaskUpdate(Input):
    workflow: Literal["planned", "active", "blocked"]
    update_note: Annotated[str, Field(max_length=2000)] = ""


class Review(Input):
    status: Literal["approved", "rejected"]
    approved: Percent | None = None
    relevance: Literal["relevant", "partial", "unrelated"] | None = None
    note: Annotated[str, Field(max_length=2000)] = ""


def session(request: Request):
    try:
        if request.app.state.signer.loads(request.cookies.get(COOKIE, ""), max_age=SESSION_SECONDS) == "manager":
            return
    except BadSignature:
        pass
    raise HTTPException(401, "ابتدا وارد سامانه شوید.")


def records(cursor):
    return [dict(row) for row in cursor]


def project_exists(conn, project):
    row = conn.execute("SELECT * FROM project_progress WHERE id=?", (project,)).fetchone()
    if row is None:
        raise HTTPException(404, "پروژه پیدا نشد.")
    return row


def verify_indicator(conn, code, criterion):
    if code and not conn.execute("SELECT 1 FROM indicators WHERE code=? AND criterion=?", (code, criterion)).fetchone():
        raise HTTPException(422, "بند ارزیابی باید با معیار پروژه یکسان باشد.")


@app.get("/api/health")
def health():
    with database() as conn:
        conn.execute("SELECT 1 FROM projects LIMIT 1").fetchone()
    return {"ok": True}


@app.post("/api/login")
def login(payload: Login, request: Request, response: Response):
    if not hmac.compare_digest(payload.password.encode(), request.app.state.password):
        raise HTTPException(401, "رمز عبور نادرست است.")
    response.set_cookie(COOKIE, request.app.state.signer.dumps("manager"), max_age=SESSION_SECONDS,
                        httponly=True, secure=request.app.state.secure, samesite="strict")
    return {"ok": True}


@app.post("/api/logout")
def logout(response: Response):
    response.delete_cookie(COOKIE)
    return {"ok": True}


secure = [Depends(session)]


@app.get("/api/dashboard", dependencies=secure)
def dashboard():
    with database() as conn:
        return {
            "projects": records(conn.execute("""SELECT p.*,
                (SELECT COUNT(*) FROM task_progress t WHERE t.project=p.id AND t.progress=100) AS completed,
                (SELECT COUNT(*) FROM task_progress t WHERE t.project=p.id AND t.progress<100
                 AND t.due < date('now','+03:30')) AS overdue,
                (SELECT COUNT(*) FROM tasks t JOIN evidence e ON e.task=t.id
                 WHERE t.project=p.id AND e.status='pending') AS pending
                FROM project_progress p ORDER BY p.id""")),
            "criteria": records(conn.execute("SELECT * FROM criteria ORDER BY id=0,id")),
            "indicators": records(conn.execute("SELECT * FROM indicators ORDER BY code")),
            "review_queue": records(conn.execute("""SELECT e.id,e.name,e.created,t.title AS task,p.id AS project,p.title
                FROM evidence e JOIN tasks t ON e.task=t.id JOIN projects p ON t.project=p.id
                WHERE e.status='pending' ORDER BY e.id LIMIT 8""")),
            "pending": conn.execute("SELECT COUNT(*) FROM evidence WHERE status='pending'").fetchone()[0],
        }


@app.post("/api/projects", status_code=201, dependencies=secure)
def create_project(payload: Project):
    with database(write=True) as conn:
        if not conn.execute("SELECT 1 FROM criteria WHERE id=?", (payload.criterion,)).fetchone():
            raise HTTPException(422, "معیار معتبر انتخاب کنید.")
        project = conn.execute(
            "INSERT INTO projects(title,criterion,owner,notes) VALUES(?,?,?,?)",
            (payload.title, payload.criterion, payload.owner, payload.notes),
        ).lastrowid
        snapshot(conn, project)
    return {"id": project}


@app.put("/api/projects/{project}", dependencies=secure)
def update_project(project: int, payload: Project):
    with database(write=True) as conn:
        parent = project_exists(conn, project)
        if payload.criterion != parent["criterion"]:
            raise HTTPException(422, "معیار پروژه پس از ایجاد ثابت است.")
        conn.execute("UPDATE projects SET title=?,owner=?,notes=? WHERE id=?",
                     (payload.title, payload.owner, payload.notes, project))
    return {"ok": True}


@app.get("/api/projects/{project}", dependencies=secure)
def get_project(project: int):
    with database() as conn:
        result = dict(project_exists(conn, project))
        tasks = records(conn.execute("SELECT * FROM task_progress WHERE project=? ORDER BY id", (project,)))
        by_id = {task["id"]: task for task in tasks}
        for task in tasks:
            task["evidence"] = []
            task["updates"] = []
            task["indicators"] = [task["indicator"]] if task["indicator"] else []
        for row in conn.execute(
            "SELECT ti.* FROM task_indicators ti JOIN tasks t ON t.id=ti.task WHERE t.project=? ORDER BY ti.indicator",
            (project,),
        ):
            codes = by_id[row["task"]]["indicators"]
            if row["indicator"] not in codes:
                codes.append(row["indicator"])
        for row in conn.execute(
            """SELECT u.* FROM task_updates u JOIN tasks t ON t.id=u.task
            WHERE t.project=? ORDER BY u.id DESC""", (project,)
        ):
            by_id[row["task"]]["updates"].append(dict(row))
        evidence_by_id = {}
        for row in conn.execute(
            """SELECT e.id,e.task,e.name,e.claimed,e.approved,e.status,e.note,e.created,e.reviewed,
            e.indicator,e.explanation,e.assessment,e.relevance
            FROM evidence e JOIN tasks t ON t.id=e.task WHERE t.project=? ORDER BY e.id DESC""",
            (project,),
        ):
            item = dict(row)
            item["assessment"] = json.loads(row["assessment"])
            item["reviews"] = []
            evidence_by_id[row["id"]] = item
            by_id[row["task"]]["evidence"].append(item)
        for row in conn.execute(
            """SELECT r.* FROM reviews r JOIN evidence e ON e.id=r.evidence
            JOIN tasks t ON t.id=e.task WHERE t.project=? ORDER BY r.id DESC""", (project,)
        ):
            evidence_by_id[row["evidence"]]["reviews"].append(dict(row))
        history = records(conn.execute("SELECT at,progress FROM history WHERE project=? ORDER BY id", (project,)))
    return {**result, "tasks": tasks, "history": history}


@app.post("/api/projects/{project}/tasks", status_code=201, dependencies=secure)
def create_task(project: int, payload: Task):
    with database(write=True) as conn:
        parent = project_exists(conn, project)
        verify_indicator(conn, payload.indicator, parent["criterion"])
        task = conn.execute(
            "INSERT INTO tasks(project,title,owner,due,weight,indicator,notes) VALUES(?,?,?,?,?,?,?)",
            (project, payload.title, payload.owner, payload.due, payload.weight, payload.indicator, payload.notes),
        ).lastrowid
        snapshot(conn, project)
    return {"id": task}


@app.put("/api/tasks/{task}", dependencies=secure)
def update_task(task: int, payload: Task):
    with database(write=True) as conn:
        row = conn.execute(
            "SELECT t.project,p.criterion FROM tasks t JOIN projects p ON t.project=p.id WHERE t.id=?", (task,)
        ).fetchone()
        if row is None:
            raise HTTPException(404, "فعالیت پیدا نشد.")
        verify_indicator(conn, payload.indicator, row["criterion"])
        conn.execute("UPDATE tasks SET title=?,owner=?,due=?,weight=?,indicator=?,notes=? WHERE id=?",
                     (payload.title, payload.owner, payload.due, payload.weight, payload.indicator, payload.notes, task))
        snapshot(conn, row["project"])
    return {"ok": True}


@app.put("/api/tasks/{task}/workflow", dependencies=secure)
def update_workflow(task: int, payload: TaskUpdate):
    with database(write=True) as conn:
        updated = conn.execute("UPDATE tasks SET workflow=?,update_note=? WHERE id=?",
                               (payload.workflow, payload.update_note, task))
        if not updated.rowcount:
            raise HTTPException(404, "فعالیت پیدا نشد.")
        conn.execute("INSERT INTO task_updates(task,workflow,note) VALUES(?,?,?)",
                     (task, payload.workflow, payload.update_note))
    return {"ok": True}


def save_evidence(task, name, body, claimed, indicator, explanation):
    extracted = document_text(name, body) if indicator else ""
    with database(write=True) as conn:
        parent = conn.execute("""SELECT t.indicator,p.criterion FROM tasks t
                              JOIN projects p ON p.id=t.project WHERE t.id=?""", (task,)).fetchone()
        if parent is None:
            raise HTTPException(404, "فعالیت پیدا نشد.")
        links = {row[0] for row in conn.execute("SELECT indicator FROM task_indicators WHERE task=?", (task,))}
        if parent["indicator"]:
            links.add(parent["indicator"])
        has_indicators = links or conn.execute("SELECT 1 FROM indicators WHERE criterion=? LIMIT 1", (parent["criterion"],)).fetchone()
        if has_indicators and not indicator:
            raise HTTPException(422, "شاخص و شرح ارتباط مستند را مشخص کنید.")
        result = {}
        if indicator:
            if links and indicator not in links:
                raise HTTPException(422, "شاخص باید از بندهای مرتبط با فعالیت باشد.")
            if not links:
                verify_indicator(conn, indicator, parent["criterion"])
            if not explanation.strip():
                raise HTTPException(422, "توضیح دهید مستند چگونه شاخص را پوشش می‌دهد.")
            target = conn.execute("SELECT title,detail FROM indicators WHERE code=?", (indicator,)).fetchone()
            result = assess(target["title"], target["detail"], name, explanation, extracted)
        evidence = conn.execute(
            """INSERT INTO evidence(task,name,body,claimed,indicator,explanation,assessment)
            VALUES(?,?,?,?,?,?,?)""",
            (task, name, body, claimed, indicator, explanation.strip(), json.dumps(result, ensure_ascii=False)),
        ).lastrowid
    return {"id": evidence}


@app.post("/api/tasks/{task}/evidence", status_code=201, dependencies=secure)
async def upload_evidence(
    task: int, file: Annotated[UploadFile, File()], claimed: Annotated[int, Form(ge=0, le=100)],
    indicator: Annotated[str | None, Form(max_length=250)] = None,
    explanation: Annotated[str, Form(max_length=2000)] = "",
):
    name = (file.filename or "").replace("\\", "/").rsplit("/", 1)[-1]
    if len(name) > 200 or any(ord(char) < 32 or ord(char) == 127 for char in name) or Path(name).suffix.lower() not in EXTENSIONS:
        raise HTTPException(422, "نام یا نوع فایل پشتیبانی نمی‌شود.")
    body = await file.read(LIMIT + 1)
    if not body or len(body) > LIMIT:
        raise HTTPException(413, "حجم فایل باید بین ۱ بایت و ۲۰ مگابایت باشد.")
    return await run_in_threadpool(save_evidence, task, name, body, claimed, indicator, explanation)


@app.get("/api/evidence/{evidence}/download", dependencies=secure)
def download(evidence: int):
    from urllib.parse import quote

    with database() as conn:
        row = conn.execute("SELECT name,body FROM evidence WHERE id=?", (evidence,)).fetchone()
        if row is None:
            raise HTTPException(404, "مستند پیدا نشد.")
    return Response(row["body"], media_type="application/octet-stream",
                    headers={"Content-Disposition": f"attachment; filename*=UTF-8''{quote(row['name'])}"})


@app.put("/api/evidence/{evidence}/review", dependencies=secure)
def review(evidence: int, payload: Review):
    if (payload.status == "approved") != (payload.approved is not None):
        raise HTTPException(422, "برای تأیید، درصد پیشرفت را وارد کنید.")
    with database(write=True) as conn:
        row = conn.execute(
            "SELECT t.project,e.status,e.indicator FROM evidence e JOIN tasks t ON t.id=e.task WHERE e.id=?", (evidence,)
        ).fetchone()
        if row is None:
            raise HTTPException(404, "مستند پیدا نشد.")
        if row["indicator"] and not payload.relevance:
            raise HTTPException(422, "نظر خود را دربارهٔ ارتباط مستند با شاخص ثبت کنید.")
        if payload.status == "approved" and payload.relevance == "unrelated":
            raise HTTPException(422, "مستند نامرتبط قابل تأیید نیست.")
        if (payload.status == "rejected" or payload.relevance == "partial") and not payload.note.strip():
            raise HTTPException(422, "دلیل رد یا محدودهٔ پوشش مستند را بنویسید.")
        conn.execute("""UPDATE evidence SET status=?,approved=?,note=?,relevance=?,
                     reviewed=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=?""",
                     (payload.status, payload.approved, payload.note, payload.relevance, evidence))
        conn.execute("INSERT INTO reviews(evidence,status,relevance,approved,note) VALUES(?,?,?,?,?)",
                     (evidence, payload.status, payload.relevance, payload.approved, payload.note))
        snapshot(conn, row["project"])
    return {"ok": True}


DIST = Path(__file__).resolve().parents[1] / "frontend" / "dist"
if (DIST / "assets").is_dir():
    app.mount("/assets", StaticFiles(directory=DIST / "assets"), name="assets")


@app.get("/", include_in_schema=False)
def frontend():
    if not (DIST / "index.html").is_file():
        raise HTTPException(503, "ابتدا فرانت‌اند را بسازید.")
    return FileResponse(DIST / "index.html")
