import { describe, expect, it } from "vitest";
import {
  adaptRobot,
  adaptTask,
  backendTaskSchema,
  backendWorldSchema,
  createWorldProjector,
  normalizeBackendUrl,
  WORLD_STATIONS,
  worldToMap,
} from "../../src/lib/backend-contract";
import { dispatchError, isStale } from "../../src/lib/fleet-domain";
import { emptyLiveSnapshot } from "../../src/lib/fleet-service";
import { backendRobot, backendTask } from "./backend-fixtures";

describe("David's REST contract", () => {
  it("converts metres to a uniform 2D scale, flips Y and preserves radians", () => {
    expect(worldToMap(WORLD_STATIONS.station_a)).toEqual({
      x: 500,
      y: 255,
      yaw: -0,
    });
    expect(worldToMap(WORLD_STATIONS.station_b)).toEqual({
      x: 300,
      y: 135,
      yaw: -0,
    });
    const origin = worldToMap({ x: 0, y: 0, theta: Math.PI / 2 });
    const diagonal = worldToMap({ x: 1, y: 1, theta: 0 });
    expect(diagonal.x - origin.x).toBe(20);
    expect(diagonal.y - origin.y).toBe(-20);
    expect(origin.yaw).toBe(-Math.PI / 2);
  });
  it("preserves world poses and does not invent battery values", () => {
    const raw = backendRobot();
    expect(adaptRobot(raw)).toMatchObject({
      worldPose: raw.pose,
      battery: null,
      heartbeat_at: raw.updated_at,
    });
  });
  it("distinguishes a fresh idle API read from an old pose update", () => {
    const raw = backendRobot();
    raw.updated_at = "2020-01-01T00:00:00Z";
    const now = Date.now();
    const robot = adaptRobot(raw, now);
    expect(robot.heartbeat_at).toBe(raw.updated_at);
    expect(isStale(robot, now)).toBe(false);
    expect(isStale(robot, now + 10_001)).toBe(true);
    const snapshot = { ...emptyLiveSnapshot(), robot };
    expect(dispatchError(snapshot, "station_b", now)).toBeNull();
  });
  it("maps nullable timestamps, state and fractional progress", () => {
    const task = adaptTask(
      backendTask({ progress: 0.437, started_at: null, error: null }),
    );
    expect(task).toMatchObject({ status: "running", progress: 44 });
    expect(task.started_at).toBeUndefined();
    expect(task.finished_at).toBeUndefined();
    expect(task.error).toBeUndefined();
  });
  it("rejects progress outside the backend 0–1 range", () => {
    expect(() =>
      backendTaskSchema.parse(backendTask({ progress: 40 })),
    ).toThrow();
  });
  it("normalizes server base URLs", () => {
    expect(normalizeBackendUrl(" http://localhost:8000/// ")).toBe(
      "http://localhost:8000",
    );
  });
  it.each([
    "ftp://localhost",
    "https://user:secret@server.test",
    "https://server.test?token=secret",
    "https://server.test/api/v1",
    "not a URL",
  ])("rejects unsafe or incorrectly scoped URL %s", (value) =>
    expect(() => normalizeBackendUrl(value)).toThrow(),
  );
  it("validates /api/v1/world payloads and projects world metres uniformly", () => {
    const world = backendWorldSchema.parse({
      adapter: "gazebo",
      world: "shapes",
      frame: "world",
      units: "meters",
      bounds: { min_x: -18, max_x: 4, min_y: -6, max_y: 9 },
      stations: {
        station_a: { id: "station_a", label: "Station A", x: -4, y: 0, theta: 0 },
        station_b: { id: "station_b", label: "Station B", x: -14, y: 6, theta: 0 },
      },
      vehicle: {
        robot_id: "robot_01",
        model: "hatchback_blue",
        length_m: 4.0,
        width_m: 1.86,
        body_offset_x_m: 0.3435,
        wheelbase_m: 2.5165,
        wheel_separation_m: 1.57,
        max_steering_rad: 0.45,
        max_speed_mps: 2.0,
        min_speed_mps: 0.2,
        goal_tolerance_m: 1.0,
        command_topic: "/model/hatchback_blue/cmd_vel",
        pose_topic: "/world/shapes/pose/info",
      },
      obstacles: [
        {
          id: "box",
          name: "box",
          shape: "box",
          pose: { x: 0, y: 0, z: 0.5, yaw: 0 },
          dimensions: { size_x: 1, size_y: 1, size_z: 1 },
          color: "#ff0000",
          static: false,
          live: true,
        },
      ],
      telemetry: {
        robot_01: {
          robot_id: "robot_01",
          connected: true,
          sim_pose_live: true,
          cmd_subscribed: true,
          pose_age_s: 0.02,
          control_mode: "idle",
          linear_x: 0,
          angular_z: 0,
          speed_mps: 0,
          steering_rad: 0,
          reverse: false,
          maneuvering: false,
          goal_station: null,
          goal_distance_m: null,
          manual_lease_expires_at: null,
          trail: [{ x: -4, y: 0, theta: 0 }],
        },
      },
      updated_at: new Date().toISOString(),
    });
    const projector = createWorldProjector(world.bounds, 800, 420);
    const p0 = projector.toSvg(0, 0);
    const p1 = projector.toSvg(1, 1);
    expect(p1.x - p0.x).toBeCloseTo(projector.scale);
    expect(p0.y - p1.y).toBeCloseTo(projector.scale);
    const roundTrip = projector.fromSvg(p1.x, p1.y);
    expect(roundTrip.x).toBeCloseTo(1);
    expect(roundTrip.y).toBeCloseTo(1);
  });
});
