"""Extract the dashboard's DATA JSON without executing the HTML."""
import argparse
import json
import re
from pathlib import Path

from .storage import database, initialize, snapshot

def import_dashboard(path):
    match = re.search(r"^\s*const DATA = (.*);\s*$", path.read_text(encoding="utf-8-sig"), re.M)
    if not match:
        raise ValueError("DATA JSON was not found in the dashboard")
    data = json.loads(match[1])
    initialize()
    with database(write=True) as conn:
        if conn.execute("SELECT 1 FROM imports WHERE name='dashboard-v2'").fetchone():
            return "Dashboard already imported."
        links = {}
        charts = {chart["id"]: chart for chart in data["charts"]}
        for criterion in data["criteria"]:
            number = criterion["n"]
            conn.execute("UPDATE criteria SET title=? WHERE id=?", (criterion["title"], number))
            for sub in criterion["subs"]:
                for band in sub.get("bands", []):
                    code = band["id"]
                    chart = charts.get(code, {})
                    detail = " • ".join(filter(None, (sub["t"], chart.get("unit"), band.get("note"), chart.get("note"))))
                    conn.execute("INSERT INTO indicators VALUES (?,?,?,?)", (code, number, band["t"], detail))
                    for action in band.get("a", []):
                        links.setdefault(action, set()).add(code)
        actions = {action["i"]: action for action in data["actions"]}
        assigned = set()
        for project in data["projects"]:
            project_id = conn.execute(
                "INSERT INTO projects(title,criterion,owner,baseline,notes) VALUES(?,?,?,?,?)",
                (project["t"], project["c"], project["unit"], project["p"],
                 " • ".join([project["srcLabel"], project["months"], *project["steps"]])),
            ).lastrowid
            for code in project["acts"]:
                add_action(conn, project_id, actions[code], data["units"], links)
                assigned.add(code)
            snapshot(conn, project_id)
        # Keep the remaining assessment actions in criterion-specific work queues.
        queues = {}
        for code, action in actions.items():
            if code in assigned:
                continue
            criterion = next(iter(action["c"]), 0)
            if criterion == 0:
                conn.execute("INSERT OR IGNORE INTO criteria VALUES (0,?)", ("بدون معیار مشخص",))
            if criterion not in queues:
                queues[criterion] = conn.execute(
                    "INSERT INTO projects(title,criterion,owner) VALUES(?,?,?)",
                    ("اقدامات ارزیابی", criterion, "مدیریت تعالی"),
                ).lastrowid
            add_action(conn, queues[criterion], action, data["units"], links)
        for project in queues.values():
            snapshot(conn, project)
        conn.execute("INSERT INTO imports VALUES('dashboard-v2')")
    return f"Imported {len(data['projects'])} source projects, {len(actions)} unique actions and {len(queues)} work queues."


def add_action(conn, project, action, units, links):
    code = action["i"]
    unit_key = action["u"]
    owner = units.get(str(unit_key), "تعیین نشده") if isinstance(units, dict) else (
        units[unit_key] if 0 <= unit_key < len(units) else "تعیین نشده"
    )
    notes = "\n".join(filter(None, (action.get("doc"), action.get("nx"), action.get("rf"))))
    task = conn.execute(
        "INSERT INTO tasks(project,title,owner,weight,notes,source_code) VALUES(?,?,?,1,?,?)",
        (project, action["t"], owner, notes, code),
    ).lastrowid
    conn.executemany("INSERT INTO task_indicators VALUES(?,?)", [(task, i) for i in sorted(links.get(code, ()))])


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("html", type=Path)
    print(import_dashboard(parser.parse_args().html))
