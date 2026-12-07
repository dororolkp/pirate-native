"""Read-only evidence for the local API and its SQLite task database."""
import argparse
import json
from pathlib import Path
import sqlite3
from urllib.error import HTTPError
from urllib.parse import urlparse
from urllib.request import Request, urlopen

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("--api-url", default="http://127.0.0.1:8017")
parser.add_argument("--database", type=Path, required=True)
args = parser.parse_args()
url = urlparse(args.api_url)
if url.scheme != "http" or url.hostname not in ("localhost", "127.0.0.1", "::1") or url.username:
    parser.error("Use the isolated local HTTP API, not a public robot endpoint.")


def read(path):
    request = Request(
        args.api_url.rstrip("/") + path,
        headers={"Origin": "http://localhost:8090", "Accept": "application/json"},
    )
    with urlopen(request, timeout=5) as response:
        return json.load(response), response.headers.get("Access-Control-Allow-Origin")


health, cors = read("/health")
robots, _ = read("/api/v1/robots")
tasks, _ = read("/api/v1/tasks?robot_id=robot_01&limit=200")
try:
    world, _ = read("/api/v1/world")
except HTTPError as error:
    if error.code != 404:
        raise
    world = None

with sqlite3.connect(args.database.resolve().as_uri() + "?mode=ro", uri=True) as database:
    rows = database.execute("SELECT state, COUNT(*) FROM tasks GROUP BY state").fetchall()
    task_ids = {row[0] for row in database.execute("SELECT task_id FROM tasks")}
api_ids = {task["task_id"] for task in tasks}
if not api_ids.issubset(task_ids):
    raise RuntimeError("API task IDs are not present in the selected database.")
print(json.dumps({
    "health": health,
    "cors_origin": cors,
    "adapter": world["adapter"] if world else "not advertised by pinned API",
    "robot": robots,
    "sqlite_task_counts": dict(rows),
    "api_tasks_verified_in_sqlite": len(api_ids),
    "world_obstacles": len(world["obstacles"]) if world else None,
}, indent=2))
