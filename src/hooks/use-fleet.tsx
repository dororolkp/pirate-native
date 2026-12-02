import {
  createContext,
  PropsWithChildren,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import { AppState } from "react-native";
import {
  API_BASE,
  ApiFleetService,
  DemoCommand,
  DemoFleetService,
  FleetService,
  LiveDriveCommand,
  StationCoordinates,
} from "../lib/fleet-service";
import { activeMission, FleetSnapshot, StationId } from "../lib/fleet-domain";
import { activityStore, ActivityCode } from "../lib/activity-store";
import { normalizeBackendUrl } from "../lib/backend-contract";

function writeRecord(
  code: ActivityCode,
  outcome: "ok" | "failed" | "info",
  isLive: boolean,
) {
  void activityStore
    .record(code, outcome, isLive ? "live" : "demo")
    .catch(() => undefined);
}

function useFleetController() {
  const [apiBase, setApiBase] = useState(API_BASE);
  const [snapshot, setSnapshot] = useState<FleetSnapshot | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [error, setError] = useState<string | null>(null);
  const [telemetryError, setTelemetryError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [connectionError, setConnectionError] = useState(false);
  const [pending, setPending] = useState(false);
  const service = useRef<FleetService | null>(null);
  const busy = useRef(false);
  const mounted = useRef(false);
  const switching = useRef(false);
  function record(code: ActivityCode, outcome: "ok" | "failed" | "info") {
    writeRecord(code, outcome, Boolean(apiBase));
  }
  useEffect(() => {
    mounted.current = true;
    let alive = true;
    let previousIssue: boolean | undefined;
    let previousTasks = new Map<string, string>();
    writeRecord("workspace_opened", "info", Boolean(apiBase));
    const instance: FleetService = apiBase
      ? new ApiFleetService(apiBase)
      : new DemoFleetService();
    service.current = instance;
    switching.current = false;
    const stop = instance.subscribe((data, issue) => {
      if (!alive) return;
      const unhealthy = Boolean(apiBase && issue);
      if (previousIssue !== undefined && previousIssue !== unhealthy)
        writeRecord(
          unhealthy ? "telemetry_unavailable" : "telemetry_recovered",
          unhealthy ? "failed" : "ok",
          Boolean(apiBase),
        );
      previousIssue = unhealthy;
      for (const task of data.missions) {
        const previous = previousTasks.get(task.task_id);
        if (previous && previous !== task.status && task.status !== "queued")
          writeRecord(
            `mission_${task.status}` as ActivityCode,
            task.status === "failed" ? "failed" : "ok",
            Boolean(apiBase),
          );
      }
      previousTasks = new Map(
        data.missions.map((task) => [task.task_id, task.status]),
      );
      setSnapshot(data);
      setNow(Date.now());
      setConnectionError(Boolean(apiBase && issue));
      setTelemetryError(issue ?? null);
    });
    const clock = setInterval(() => setNow(Date.now()), 1000);
    const appState = AppState.addEventListener("change", (state) => {
      instance.setActive?.(state === "active");
      const update =
        state === "active"
          ? instance.refresh()
          : !apiBase
            ? instance.demo("manual-off")
            : undefined;
      // Never retain demo manual mode when the app is backgrounded.
      void update?.catch(() => {
        if (alive)
          setError(
            "Workspace update failed. Refresh telemetry before continuing.",
          );
      });
    });
    return () => {
      mounted.current = false;
      alive = false;
      stop();
      clearInterval(clock);
      appState.remove();
      service.current = null;
    };
  }, [apiBase]);
  function connectBackend(value: string) {
    try {
      if (
        switching.current ||
        busy.current ||
        (snapshot &&
          (activeMission(snapshot) || snapshot.robot.status === "busy")) ||
        service.current?.canSwitch?.() === false
      )
        throw new Error(
          "Finish or cancel active work and reconcile unknown command outcomes before switching connections.",
        );
      const base = value.trim() ? normalizeBackendUrl(value) : "";
      setError(null);
      setTelemetryError(null);
      setNotice(
        base
          ? "Backend selected. Waiting for authoritative telemetry."
          : "Local demo selected. No backend commands will be sent.",
      );
      setConnectionError(Boolean(base));
      if (base !== apiBase) {
        switching.current = true;
        setSnapshot(null);
        setApiBase(base);
      } else {
        void service.current
          ?.refresh()
          .catch(() => setError("Could not refresh the selected connection."));
      }
      return true;
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : "Invalid backend URL.");
      return false;
    }
  }
  async function act(
    action: (instance: FleetService) => Promise<void>,
    success: string,
    code: ActivityCode,
  ) {
    if (!service.current || busy.current || switching.current) return false;
    busy.current = true;
    setPending(true);
    setError(null);
    setNotice(null);
    try {
      await action(service.current);
      record(code, "ok");
      if (mounted.current) setNotice(success);
      return true;
    } catch (issue) {
      record(code, "failed");
      if (mounted.current)
        setError(
          issue instanceof Error
            ? issue.message
            : "Command failed. Check current status.",
        );
      return false;
    } finally {
      busy.current = false;
      if (mounted.current) setPending(false);
    }
  }
  return {
    snapshot,
    now,
    error: telemetryError || error,
    notice,
    pending,
    connectionError,
    isLive: Boolean(apiBase),
    apiBase,
    connectBackend,
    dismiss: () => {
      setError(null);
      setTelemetryError(null);
      setNotice(null);
    },
    dispatch: (destination: StationId) =>
      act(
        (s) => s.dispatch(destination),
        "Mission accepted. Follow its progress on the map.",
        "mission_dispatch",
      ),
    cancel: (id: string) =>
      act(
        (s) => s.cancel(id),
        apiBase
          ? "Backend acknowledged cancellation. Check robot status before new work."
          : "Mission canceled. Simulated motion stopped.",
        "mission_cancel",
      ),
    demo: (command: DemoCommand) =>
      act(
        (s) => s.demo(command),
        command === "reset"
          ? "Demo reset. Sample missions restored."
          : "Simulation updated.",
        "demo_control",
      ),
    refresh: () =>
      act(
        (s) => s.refresh(),
        "Telemetry refresh requested.",
        "telemetry_refresh",
      ),
    drive: async (command: LiveDriveCommand) => {
      if (!service.current?.drive || switching.current) return false;
      try {
        await service.current.drive(command);
        return true;
      } catch (issue) {
        if (mounted.current)
          setError(
            issue instanceof Error
              ? issue.message
              : "Drive command failed. Check robot status.",
          );
        return false;
      }
    },
    stopRobot: async () => {
      if (!service.current?.stopRobot || switching.current) return false;
      try {
        await service.current.stopRobot();
        if (mounted.current) setNotice("Stop command sent to robot.");
        return true;
      } catch (issue) {
        if (mounted.current)
          setError(
            issue instanceof Error
              ? issue.message
              : "Stop command failed. Check robot status.",
          );
        return false;
      }
    },
    updateStation: async (stationId: StationId, coords: StationCoordinates) => {
      if (!service.current?.updateStation || switching.current) return false;
      setPending(true);
      setError(null);
      try {
        await service.current.updateStation(stationId, coords);
        if (mounted.current) {
          const label = stationId === "station_a" ? "Station A" : "Station B";
          setNotice(
            `${label} updated to (${coords.x.toFixed(2)}, ${coords.y.toFixed(2)} m).`,
          );
        }
        return true;
      } catch (issue) {
        if (mounted.current)
          setError(
            issue instanceof Error
              ? issue.message
              : "Could not update station coordinates.",
          );
        return false;
      } finally {
        if (mounted.current) setPending(false);
      }
    },
    resetStations: async () => {
      if (!service.current?.resetStations || switching.current) return false;
      setPending(true);
      setError(null);
      try {
        await service.current.resetStations();
        if (mounted.current) setNotice("Stations reset to default coordinates.");
        return true;
      } catch (issue) {
        if (mounted.current)
          setError(
            issue instanceof Error
              ? issue.message
              : "Could not reset stations.",
          );
        return false;
      } finally {
        if (mounted.current) setPending(false);
      }
    },
  };
}
export type FleetController = ReturnType<typeof useFleetController>;
const Context = createContext<FleetController | null>(null);
export function FleetProvider({ children }: PropsWithChildren) {
  const fleet = useFleetController();
  return <Context.Provider value={fleet}>{children}</Context.Provider>;
}
export function useFleet() {
  const context = useContext(Context);
  if (!context) throw new Error("FleetProvider is required.");
  return context;
}
