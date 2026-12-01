import os
import sqlite3
from contextlib import contextmanager
from pathlib import Path

DB = Path(os.environ.get("TAALI_DB", "data/taali.sqlite3"))

SCHEMA = """
CREATE TABLE IF NOT EXISTS criteria(id INTEGER PRIMARY KEY, title TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS indicators(
    code TEXT PRIMARY KEY, criterion INTEGER NOT NULL REFERENCES criteria(id),
    title TEXT NOT NULL, detail TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS projects(
    id INTEGER PRIMARY KEY, title TEXT NOT NULL, criterion INTEGER NOT NULL REFERENCES criteria(id),
    owner TEXT NOT NULL, baseline REAL, notes TEXT NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS tasks(
    id INTEGER PRIMARY KEY, project INTEGER NOT NULL REFERENCES projects(id),
    title TEXT NOT NULL, owner TEXT NOT NULL, due TEXT, weight INTEGER NOT NULL,
    indicator TEXT REFERENCES indicators(code), notes TEXT NOT NULL DEFAULT '',
    source_code TEXT
);
CREATE TABLE IF NOT EXISTS task_indicators(
    task INTEGER REFERENCES tasks(id), indicator TEXT REFERENCES indicators(code),
    PRIMARY KEY(task, indicator)
);
CREATE TABLE IF NOT EXISTS evidence(
    id INTEGER PRIMARY KEY, task INTEGER NOT NULL REFERENCES tasks(id), name TEXT NOT NULL,
    body BLOB NOT NULL, claimed INTEGER NOT NULL, approved INTEGER,
    status TEXT NOT NULL DEFAULT 'pending', note TEXT NOT NULL DEFAULT '',
    created TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    reviewed TEXT
);
CREATE INDEX IF NOT EXISTS evidence_task ON evidence(task);
CREATE TABLE IF NOT EXISTS history(
    id INTEGER PRIMARY KEY, project INTEGER NOT NULL REFERENCES projects(id), progress REAL NOT NULL,
    at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS history_project ON history(project);
CREATE TABLE IF NOT EXISTS task_updates(
    id INTEGER PRIMARY KEY, task INTEGER NOT NULL REFERENCES tasks(id),
    workflow TEXT NOT NULL, note TEXT NOT NULL,
    at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS task_updates_task ON task_updates(task);
CREATE TABLE IF NOT EXISTS reviews(
    id INTEGER PRIMARY KEY, evidence INTEGER NOT NULL REFERENCES evidence(id),
    status TEXT NOT NULL, relevance TEXT, approved INTEGER, note TEXT NOT NULL,
    at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS reviews_evidence ON reviews(evidence);
CREATE TABLE IF NOT EXISTS imports(name TEXT PRIMARY KEY);
CREATE VIEW IF NOT EXISTS task_progress AS
SELECT t.*, COALESCE((SELECT MAX(e.approved) FROM evidence e WHERE e.task=t.id
AND e.status='approved'), 0) AS progress FROM tasks t;
CREATE VIEW IF NOT EXISTS project_progress AS
SELECT p.*, c.title AS criterion_title,
COALESCE(ROUND(SUM(t.progress*t.weight)*1.0/NULLIF(SUM(t.weight),0),1),0) AS progress,
COUNT(t.id) AS task_count FROM projects p JOIN criteria c ON c.id=p.criterion
LEFT JOIN task_progress t ON t.project=p.id GROUP BY p.id;
"""

@contextmanager
def database(write=False):
    DB.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(DB, timeout=15)
    conn.row_factory = sqlite3.Row
    try:
        conn.execute("PRAGMA foreign_keys=ON")
        with conn:
            conn.execute("BEGIN IMMEDIATE" if write else "BEGIN")
            yield conn
    finally:
        conn.close()


def initialize():
    DB.parent.mkdir(parents=True, exist_ok=True)
    with sqlite3.connect(DB) as conn:
        conn.execute("PRAGMA journal_mode=WAL")
        conn.executescript(SCHEMA)
        conn.execute("BEGIN IMMEDIATE")
        columns = {
            "tasks": {"workflow": "TEXT NOT NULL DEFAULT 'planned'", "update_note": "TEXT NOT NULL DEFAULT ''"},
            "evidence": {
                "indicator": "TEXT REFERENCES indicators(code)", "explanation": "TEXT NOT NULL DEFAULT ''",
                "assessment": "TEXT NOT NULL DEFAULT '{}'", "relevance": "TEXT",
            },
        }
        for table, additions in columns.items():
            existing = {row[1] for row in conn.execute(f"PRAGMA table_info({table})")}
            for column, definition in additions.items():
                if column not in existing:
                    conn.execute(f"ALTER TABLE {table} ADD COLUMN {column} {definition}")
        conn.executemany("INSERT OR IGNORE INTO criteria VALUES (?,?)", enumerate((
            "فلسفه وجودی، چشم‌انداز و استراتژی", "فرهنگ سازمانی و رهبری",
            "تعامل با ذی‌نفعان", "خلق ارزش پایدار", "پیشبرد عملکرد و تحول",
            "برداشت‌های ذی‌نفعان", "عملکرد راهبردی و عملیاتی"
        ), 1))


def snapshot(conn, project):
    conn.execute(
        "INSERT INTO history(project,progress) SELECT id,progress FROM project_progress WHERE id=?",
        (project,),
    )
