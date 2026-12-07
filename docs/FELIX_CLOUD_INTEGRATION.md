# Felix: Frontend and Cloud Integration

## Meeting Scope

Based on the supplied 6 December meeting photographs, Felix owns frontend
deployment, backend URL configuration, A/B remote-navigation UI, live position
and status monitoring, connection feedback, multi-robot interface research, and
mobile/desktop accessibility. The app stays React Native/Expo, as required by
this project, rather than migrating to the photographs' Next.js example.

The architecture remains:

```text
React Native web / Vercel
  -> HTTPS backend API
    -> task state machine + SQLite
      -> robot adapter
        -> headless Gazebo
```

The browser never connects to SQLite or Gazebo Transport directly. A robot
backend must not be publicly exposed without authentication and access controls.

## Versions and Recommendation

| Component                     | Verified revision                          | Result                                                                                     |
| ----------------------------- | ------------------------------------------ | ------------------------------------------------------------------------------------------ |
| Gazebo-Simulator              | `b0f69479b645dea097dc55b9c023f237986e7817` | Real headless Gazebo Sim 8.15.0, Ubuntu 24.04 WSL                                          |
| Requested ROS backend         | `5b35ea37dd44a69d05e8488fa201b53f5fe4168b` | A/B tasks, robot poses, history and SSE; 61 backend tests passed                           |
| Existing extended ROS backend | `dc217cc3f1b2eb99647812ca5624f17570513bb8` | Adds world geometry, editable stations and deadman-leased driving; 68 backend tests passed |

The extended backend is the preferred compatible integration for this frontend:
it exposes the evidence needed for simulator monitoring and manual-driving
guards. Both backend revisions were tested without modifying their source.
The exact requested revision still works for navigation; unsupported controls
are disabled, rather than sending requests to nonexistent endpoints.

This is not a claim to have found a globally optimal robotics controller.
The backend's goal seeker has no obstacle-avoidance planner. Faster steering,
smaller arrival tolerances or higher velocity should not be selected by the
frontend without simulator collision/stopping tests and Luis/David's agreement.
ROS 2/Nav2 is not installed in this WSL instance. These upstream applications
communicate using Gazebo Transport, so the verified run is real Gazebo
integration, not ROS 2/Nav2 verification.

Release-time Expo checks identified compatible patches: Expo `58.1.1`,
Metro runtime `58.0.18`, FileSystem `58.0.16` and Router `58.0.34`. These were
installed using `expo install --fix`, not arbitrary SDK upgrades. The existing
transitive minimatch overrides now require `^11.0.10` to address the low-severity
matcher-cache advisory. No runtime UI library was added.

## Implemented Frontend Work

- Mission operations panel: observed connection, acceptance, movement and
  arrival milestones; reported progress, elapsed time, goal distance when
  available, world pose, source timestamp and API read latency.
- Measured throughput: completed tasks in the rolling hour, nearest-rank P95
  travel duration and mean loaded-task queue delay. No fabricated capacity or
  ETA; a 200-task history cap is disclosed.
- Web SSE robot/world/task bursts are coalesced into bounded UI updates.
  Valid robot frames permit 5-second read reconciliation instead of 500ms
  reads. Idle streams/native clients retain portable 500ms polling, history
  refresh every 5 seconds, and bounded outage backoff.
- Unchanged history/world objects are shared rather than JSON-cloned for every
  robot frame. Mission filtering/metrics are memoized and unchanged mission
  ledgers avoid needless rerendering.
- Older polling/SSE messages cannot undo newer robot timestamps or resurrect
  terminal tasks. A locally accepted queued placeholder may advance to
  authoritative backend state despite client/server clock differences.
- One manual pulse in flight, 250ms client timeout, no queued or replayed motion
  commands, advertised Ackermann speed/yaw limits, and explicit stop after
  release/focus loss/failure. Stop requests follow the bounded pending pulse.
- Simulator pose age and command-subscriber checks gate control when the
  backend supplies those fields. Busy/manual/pending work blocks connection
  switching; station mutations share the command guard.
- Manual buttons require the world/leased-driving extension. Stop is labeled
  as a request, not a certified emergency stop. The backend remains responsible
  for leases, global exclusivity, command authorization and protective stopping.
- Responsive cards, touch controls, progress accessibility, and finite
  reduced-motion-aware entrance animation using existing dependencies.
- Capability roadmap: mobile navigation is the current integration; arms
  propose joint-state monitoring, drones 3D position, and humanoids basic
  status. These are research proposals, not fabricated connected robots or
  universal motion commands.

The newer backend does not enforce the frontend's optional sequence field or
provide an exclusive per-user teleoperation lease. Cross-client command
ordering/ownership is still a backend milestone. The client improvements do
not make an unauthenticated public controller safe.

## Local Run

Current frontend preview: `http://localhost:8090`.
Current isolated extended backend: `http://127.0.0.1:8017`.
The Gazebo server is headless, with `GZ_PARTITION=felix-local-8017`.
The existing service on port 8000 was left untouched.

Open Settings, enter `http://127.0.0.1:8017`, press **Connect backend**, then
open Overview. Use **Send to Station B**, wait for completed status, then
**Send to Station A**. Robots provides leased manual driving only when the
extension is detected. No manual control panel from `car_controls.py` should
run at the same time: it competes with the backend command publisher.

To restart the real stack in PowerShell:

```powershell
wsl -d Ubuntu-24.04 -- bash /mnt/c/Users/leekw/Documents/startupReactNative/scripts/run-robotics-local.sh /mnt/c/Users/leekw/Documents/rosbackend /mnt/c/Users/leekw/Documents/Gazebo-Simulator 8017 gazebo
```

In another terminal:

```powershell
npm run build:web
npx serve dist -l 8090
```

For Metro/Expo development instead of the exported preview:

```powershell
npx expo start --web --port 8081
```

Use an SDK 58-compatible Expo Go/development build for native testing. Native
devices cannot use the PC's loopback address. This launcher intentionally binds
only to loopback; a LAN/native setup needs an explicit trusted-network security
configuration, not an accidental public bind.

Linux prerequisites: Ubuntu 24.04, Python 3.12 with `python3-venv`, Gazebo
Harmonic and its `gz.transport13`/`gz.msgs10` Python bindings. The launcher
creates a `--system-site-packages` venv in the user's cache and installs
upstream requirements. Source is not vendored into the frontend repository.
For deployment reproducibility, David should lock Python dependencies: the
upstream requirements currently specify ranges.

The launcher uses a separate SQLite file under
`~/.cache/felix-robotics-8017/robots.db`, matches simulator/backend partitions,
rejects occupied ports, disables mock control routes, and cleans up its own
processes on termination. It does not modify source secrets or existing data.
To run mock mode without Gazebo, replace the final argument with `mock`.
The pinned backend was run separately on port 8016 and stopped after testing.

## Verification Evidence

Frontend validation includes lint, TypeScript, 212 unit tests, 72 desktop/mobile
browser regressions, and successful web/Android/iOS JavaScript bundle exports.
Native bundle export is not device testing or signed binary distribution.
Expo Doctor passed 20/20, npm audit reported zero vulnerabilities, and Linux
and Windows lockfile installation dry runs passed. Unit test workers are bounded
to four locally and two in CI to avoid exhausting the machine during builds.

Both real tests dispatch from the browser and verify backend terminal state
and actual Gazebo pose, not local demo animations:

| Run                                     | Station B wall time / goal error | Station A wall time / goal error |
| --------------------------------------- | -------------------------------- | -------------------------------- |
| Requested backend                       | 37.994s / 0.974m                 | 34.143s / 0.978m                 |
| Extended backend                        | 26.711s / 0.979m                 | 14.164s / 0.958m                 |
| Extended backend, final frontend repeat | 36.213s / 0.973m                 | 31.083s / 0.962m                 |
| Extended backend, patched SDK repeat    | 35.829s / 0.948m                 | 34.164s / 0.979m                 |

Both use the backend's configured 1m arrival tolerance. These are single-run
acceptance observations under different local CPU loads, not controlled speed
benchmarks. The extended run also verified manual mode while holding a button
and return to idle after release.

Read-only database evidence:

```powershell
wsl -d Ubuntu-24.04 -- python3 /mnt/c/Users/leekw/Documents/startupReactNative/scripts/verify-robotics-local.py --api-url http://127.0.0.1:8017 --database /home/ubuntu/.cache/felix-robotics-8017/robots.db
```

The initial probe confirmed health `ok`, CORS for `http://localhost:8090`, a connected
Gazebo robot, six world obstacles, and both API completed-task IDs present in
the SQLite database. Subsequent acceptance repeats add further completed tasks.
The probe never writes the database or sends robot commands.

Repeat the real browser acceptance test only against this isolated simulator:

```powershell
$env:TEST_BASE_URL = "http://localhost:8090"
$env:SIMULATOR_TEST_URL = "http://127.0.0.1:8017"
npx playwright test tests/e2e/simulator-live.spec.ts --project desktop
```

Do not set this variable for a physical robot or shared production controller.
Each Playwright invocation uses a process-specific temporary artifact folder
to prevent concurrent runs deleting each other's traces.

## Cloud Acceptance Still Needs Team Access

The frontend can be deployed independently to Vercel. A safe production bundle
does not contain `localhost` as its API URL. Reopening it defaults to demo
unless an approved build-time endpoint is configured.

David/Luis must supply the Ubuntu VM, SSH access, domain/TLS, authentication
mechanism and approved station/frame configuration. No VM credentials or
reachable secured cloud endpoint were provided, so backend/simulator cloud
deployment and cross-computer remote navigation are not claimed complete.
The local run does not satisfy the meeting's remote-cloud completion condition.

Recommended VM operating model:

1. Use separate unprivileged simulator and backend services on the same VM.
   Set matching `GZ_PARTITION` and bundled resource paths. Keep Gazebo/ROS ports
   internal and run the world headlessly.
2. Bind FastAPI to loopback. Use one backend worker: adapters, task execution and
   SSE fan-out are in-process and not coordinated across multiple workers.
3. Put TLS and an authenticated gateway in front of the API. Decide how both
   fetch and web EventSource authenticate; do not bake secret tokens into
   `EXPO_PUBLIC_*`, URLs, Vercel assets or source.
4. Allow only the actual frontend origin in CORS. Configure a persistent database
   volume, backups, restart policy, logs and `/health` checks. Health alone does
   not prove simulator readiness.
5. Configure the approved public base URL as Vercel's
   `EXPO_PUBLIC_API_BASE_URL`, rebuild, and test B-arrival-A from another computer.
6. Verify robot telemetry freshness, lease expiration, cancellation, disconnect,
   restart/interrupted-task behavior and access denial before broader release.

No paid cloud resource was provisioned, no unauthenticated tunnel was created,
and no physical robot was connected. Signed Android/iOS distribution remains
dependent on Expo and platform signing credentials.
