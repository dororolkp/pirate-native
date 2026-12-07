import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiFleetService } from "../../src/lib/fleet-service";
import { FleetSnapshot, dispatchError } from "../../src/lib/fleet-domain";
import { backendRobot, backendTask, backendWorld } from "./backend-fixtures";

class FakeEventSource {
  static instance: FakeEventSource;
  listeners = new Map<string, (event: { data: string }) => void>();
  constructor() {
    FakeEventSource.instance = this;
  }
  addEventListener(type: string, listener: (event: { data: string }) => void) {
    this.listeners.set(type, listener);
  }
  close() {}
  emit(type: string, data: unknown) {
    this.listeners.get(type)?.({ data: JSON.stringify({ data }) });
  }
}

describe("Live transport throughput and command safety", () => {
  let service: ApiFleetService;
  let stop: () => void;
  let snapshot: FleetSnapshot;
  let fetcher: ReturnType<typeof vi.fn>;
  let world: ReturnType<typeof backendWorld>;
  let robot: ReturnType<typeof backendRobot>;
  const response = (data: unknown) =>
    Promise.resolve(new Response(JSON.stringify(data)));
  beforeEach(async () => {
    vi.useFakeTimers();
    world = backendWorld();
    robot = backendRobot();
    fetcher = vi.fn((url: string) =>
      response(
        url.endsWith("/world") ? world : url.endsWith("/robots") ? [robot] : [],
      ),
    );
    vi.stubGlobal("fetch", fetcher);
    vi.stubGlobal("EventSource", FakeEventSource);
    service = new ApiFleetService("https://robot.example");
    stop = service.subscribe((value) => {
      snapshot = value;
    });
    await service.refresh();
  });
  afterEach(() => {
    stop();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });
  it("coalesces robot bursts and reduces reads while valid robot frames arrive", async () => {
    const source = FakeEventSource.instance;
    for (let second = 0; second < 5; second++) {
      for (let frame = 0; frame < 10; frame++) {
        source.emit("robot", {
          ...robot,
          updated_at: new Date().toISOString(),
          pose: { ...robot.pose, x: frame },
        });
      }
      await vi.advanceTimersByTimeAsync(1000);
    }
    expect(
      fetcher.mock.calls.filter(([url]) => url.endsWith("/robots")).length,
    ).toBeLessThanOrEqual(3);
    expect(snapshot.transport?.mode).toBe("stream");
    expect(snapshot.robot.worldPose?.x).toBe(9);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(snapshot.transport?.mode).toBe("polling");
    expect(
      fetcher.mock.calls.filter(([url]) => url.endsWith("/robots")).length,
    ).toBeGreaterThan(3);
  });
  it("does not regress terminal missions from delayed SSE frames", async () => {
    const source = FakeEventSource.instance;
    source.emit("task", backendTask({ state: "completed" }));
    source.emit("task", backendTask({ state: "running" }));
    await vi.advanceTimersByTimeAsync(100);
    expect(snapshot.missions[0].status).toBe("completed");
  });
  it("shares unchanged history without mutating a previously published robot", async () => {
    const previous = snapshot;
    FakeEventSource.instance.emit("robot", {
      ...robot,
      updated_at: new Date().toISOString(),
      pose: { ...robot.pose, x: 20 },
    });
    await vi.advanceTimersByTimeAsync(100);
    expect(snapshot.missions).toBe(previous.missions);
    expect(snapshot.world).toBe(previous.world);
    expect(previous.robot.worldPose?.x).toBe(-4);
    expect(snapshot.robot.worldPose?.x).toBe(20);
  });
  it("drops overlapping drive pulses and sends stop after the in-flight pulse", async () => {
    let deliver!: (response: Response) => void;
    fetcher.mockImplementation((url: string) => {
      if (url.endsWith("/drive"))
        return new Promise<Response>((resolve) => {
          deliver = resolve;
        });
      if (url.endsWith("/stop")) return response(robot);
      return response(
        url.endsWith("/world") ? world : url.endsWith("/robots") ? [robot] : [],
      );
    });
    const first = service.drive({ linear_x: 1, angular_z: 0 });
    await service.drive({ linear_x: 1, angular_z: 0 });
    const stopping = service.stopRobot();
    await service.drive({ linear_x: 1, angular_z: 0 });
    expect(
      fetcher.mock.calls.filter(([url]) => url.endsWith("/drive")),
    ).toHaveLength(1);
    expect(
      fetcher.mock.calls.filter(([url]) => url.endsWith("/stop")),
    ).toHaveLength(0);
    deliver(new Response("{}"));
    await Promise.all([first, stopping]);
    expect(
      fetcher.mock.calls.filter(([url]) => url.endsWith("/stop")),
    ).toHaveLength(1);
  });
  it("blocks stale simulator control and invalid Ackermann limits", async () => {
    await expect(service.drive({ linear_x: 1, angular_z: 9 })).rejects.toThrow(
      "Ackermann",
    );
    world.telemetry.robot_01.pose_age_s = 2;
    await vi.advanceTimersByTimeAsync(500);
    await service.refresh();
    expect(dispatchError(snapshot, "station_b")).toContain(
      "Simulator telemetry",
    );
    await expect(service.drive({ linear_x: 1, angular_z: 0 })).rejects.toThrow(
      "fresh simulator",
    );
  });
  it("times out one slow pulse without replaying it", async () => {
    fetcher.mockImplementation((url: string, options: RequestInit) => {
      if (!url.endsWith("/drive")) return response([]);
      return new Promise<Response>((_, reject) =>
        options.signal?.addEventListener("abort", () =>
          reject(new Error("aborted")),
        ),
      );
    });
    const driving = expect(
      service.drive({ linear_x: 1, angular_z: 0 }),
    ).rejects.toThrow("timed out");
    await vi.advanceTimersByTimeAsync(250);
    await driving;
    expect(
      fetcher.mock.calls.filter(([url]) => url.endsWith("/drive")),
    ).toHaveLength(1);
  });
});
