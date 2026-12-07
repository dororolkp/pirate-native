#!/usr/bin/env bash
# Local-only integration: never expose unauthenticated robot commands to the LAN.
set -euo pipefail

backend="${1:?Usage: run-robotics-local.sh BACKEND_CHECKOUT SIMULATOR_CHECKOUT [PORT] [ADAPTER]}"
simulator="${2:?Supply the Gazebo-Simulator checkout}"
port="${3:-8016}"
adapter="${4:-gazebo}"
[[ "$port" =~ ^[0-9]+$ ]] && (( port > 1024 && port < 65536 )) || { echo "Invalid port"; exit 1; }
[[ "$adapter" == "gazebo" || "$adapter" == "mock" ]] || { echo "Invalid adapter"; exit 1; }
[[ -f "$backend/backend/app/main.py" && -f "$simulator/world_drivable.sdf" ]] || { echo "Check checkout paths"; exit 1; }
command -v python3 >/dev/null
if ss -ltn "sport = :$port" | grep -q LISTEN; then
  echo "Port $port is already in use; choose an isolated port."
  exit 1
fi
runtime="${XDG_CACHE_HOME:-$HOME/.cache}/felix-robotics-$port"
mkdir -p "$runtime"
if [[ ! -x "$runtime/venv/bin/python" ]]; then
  python3 -m venv --system-site-packages "$runtime/venv"
fi
"$runtime/venv/bin/pip" install -r "$backend/backend/requirements.txt"
export BACKEND_ADAPTER="$adapter"
export BACKEND_DATABASE_URL="sqlite:///$runtime/robots.db"
export BACKEND_GAZEBO_WORLD_SDF="$simulator/world_drivable.sdf"
export BACKEND_CORS_ORIGINS='["http://localhost:8081","http://127.0.0.1:8081","http://localhost:8090","http://127.0.0.1:8090"]'
export BACKEND_MOCK_CONTROLS_ENABLED=false
export GZ_PARTITION="felix-local-$port"
export GZ_SIM_RESOURCE_PATH="$simulator:$simulator/models:$simulator/models/hatchback_drivable${GZ_SIM_RESOURCE_PATH:+:$GZ_SIM_RESOURCE_PATH}"
export PROTOCOL_BUFFERS_PYTHON_IMPLEMENTATION=python
sim_pid=""
api_pid=""
cleanup() {
  [[ -z "$api_pid" ]] || kill "$api_pid" 2>/dev/null || true
  [[ -z "$sim_pid" ]] || kill "$sim_pid" 2>/dev/null || true
  wait 2>/dev/null || true
}
trap cleanup EXIT
trap 'exit 130' INT TERM
if [[ "$adapter" == "gazebo" ]]; then
  command -v gz >/dev/null
  "$runtime/venv/bin/python" -c 'import gz.transport13, gz.msgs10'
  gz sim -s -r "$simulator/world_drivable.sdf" >"$runtime/gazebo.log" 2>&1 &
  sim_pid=$!
  echo "Headless Gazebo PID $sim_pid; partition $GZ_PARTITION; log $runtime/gazebo.log"
fi
echo "Backend http://127.0.0.1:$port; isolated SQLite database $runtime/robots.db"
"$runtime/venv/bin/python" -m uvicorn app.main:app --app-dir "$backend/backend" --host 127.0.0.1 --port "$port" &
api_pid=$!
# Exit and clean up if either service fails; do not leave an orphan controller.
if [[ -n "$sim_pid" ]]; then
  wait -n "$api_pid" "$sim_pid"
else
  wait "$api_pid"
fi
