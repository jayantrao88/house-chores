"""Export the planning canvas's tasks into the data repo (../house-chores-data/tasks.json).

Run once before go-live (or again to overwrite the task list from the canvas):
    python3 house-chores/scripts/export_canvas.py
"""
import json
from pathlib import Path

CANVAS_DATA = Path.home() / ".cursor/projects/Users-jayantrao-Documents-Projects-House-Management/canvases/house-cleaning-schedule.canvas.data.json"
DATA_REPO = Path(__file__).resolve().parents[2] / "house-chores-data"

tasks = []
for t in json.loads(CANVAS_DATA.read_text())["tasks_v2"]:
    tasks.append({
        "id": t["id"],
        "name": t["name"],
        "room": t["room"],
        "every_days": t["every"],
        "schedule_type": t["type"],
        "anchor": t["anchor"] if t["type"] == "fixed" else None,
        "owner": t["owner"],
        "grace_days": t["grace"],
        "est_minutes": t["minutes"],
        "notes": t["notes"] or "",
        "active": True,
    })

DATA_REPO.mkdir(exist_ok=True)
(DATA_REPO / "completions").mkdir(exist_ok=True)
(DATA_REPO / "tasks.json").write_text(json.dumps(tasks, indent=1, ensure_ascii=False) + "\n")

members = DATA_REPO / "members.json"
if not members.exists():
    members.write_text(json.dumps([
        {"name": "Jayant", "morning": "09:00", "evening": "21:00"},
        {"name": "Sindhu", "morning": "09:00", "evening": "21:00"},
    ], indent=1) + "\n")
subs = DATA_REPO / "subscriptions.json"
if not subs.exists():
    subs.write_text("[]\n")
keep = DATA_REPO / "completions" / ".gitkeep"
keep.touch()

print(f"Wrote {len(tasks)} tasks to {DATA_REPO / 'tasks.json'}")
