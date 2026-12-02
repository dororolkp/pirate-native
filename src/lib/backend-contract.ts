import { z } from "zod";
import type { Mission, Robot, StationId } from "./fleet-domain";

// David's config.py defaults. Keep overrides synchronized with BACKEND_STATIONS.
export const WORLD_STATIONS = {
  station_a: { x: -4, y: 0, theta: 0 },
  station_b: { x: -14, y: 6, theta: 0 },
} as const;
export const WORLD_BOUNDS = { minX: -18, maxX: 0, minY: -4, maxY: 10 };

export function worldToMap(pose: { x: number; y: number; theta: number }) {
  return {
    x: 220 + (pose.x - WORLD_BOUNDS.minX) * 20,
    y: 335 - (pose.y - WORLD_BOUNDS.minY) * 20,
    yaw: -pose.theta,
  };
}

const timestamp = z.iso.datetime({ offset: true });
export const backendRobotSchema = z.object({
  robot_id: z.string().min(1),
  connected: z.boolean(),
  state: z.enum(["idle", "busy", "offline"]),
  pose: z.object({
    x: z.number().finite(),
    y: z.number().finite(),
    theta: z.number().finite(),
  }),
  current_task_id: z.string().min(1).nullable(),
  updated_at: timestamp,
});
export const backendTaskSchema = z.object({
  task_id: z.string().min(1),
  robot_id: z.string().min(1),
  destination: z.enum(["station_a", "station_b"]),
  state: z.enum(["queued", "running", "completed", "failed", "canceled"]),
  progress: z.number().min(0).max(1),
  created_at: timestamp,
  updated_at: timestamp,
  started_at: timestamp.nullable(),
  finished_at: timestamp.nullable(),
  error: z.string().nullable(),
});
export type BackendRobot = z.infer<typeof backendRobotSchema>;
export type BackendTask = z.infer<typeof backendTaskSchema>;

const initialPoseSchema = z.object({
  x: z.number().finite(),
  y: z.number().finite(),
  theta: z.number().finite(),
  source: z.enum(["simulator_live", "simulator_sdf", "config"]),
});

const worldBoundsSchema = z.object({
  min_x: z.number().finite(),
  max_x: z.number().finite(),
  min_y: z.number().finite(),
  max_y: z.number().finite(),
});

export const backendWorldSchema = z.object({
  adapter: z.enum(["mock", "gazebo"]),
  world: z.string().min(1),
  frame: z.literal("world"),
  units: z.literal("meters"),
  bounds: worldBoundsSchema,
  ground_plane: worldBoundsSchema.optional(),
  stations: z.record(
    z.string(),
    z.object({
      id: z.string().min(1),
      label: z.string().min(1),
      x: z.number().finite(),
      y: z.number().finite(),
      theta: z.number().finite(),
    }),
  ),
  initial_pose: initialPoseSchema.optional(),
  vehicle: z.object({
    robot_id: z.string().min(1),
    model: z.string().min(1),
    length_m: z.number().positive(),
    width_m: z.number().positive(),
    body_offset_x_m: z.number().finite(),
    wheelbase_m: z.number().positive(),
    wheel_separation_m: z.number().positive(),
    max_steering_rad: z.number().positive(),
    max_speed_mps: z.number().positive(),
    min_speed_mps: z.number().nonnegative(),
    goal_tolerance_m: z.number().positive(),
    command_topic: z.string().min(1),
    pose_topic: z.string().min(1),
  }),
  obstacles: z.array(
    z.object({
      id: z.string().min(1),
      name: z.string().min(1),
      shape: z.enum([
        "box",
        "cylinder",
        "sphere",
        "capsule",
        "ellipsoid",
        "cone",
      ]),
      pose: z.object({
        x: z.number().finite(),
        y: z.number().finite(),
        z: z.number().finite(),
        yaw: z.number().finite(),
      }),
      dimensions: z.record(z.string(), z.number().finite()),
      color: z.string().min(1),
      static: z.boolean(),
      live: z.boolean(),
    }),
  ),
  telemetry: z.record(
    z.string(),
    z.object({
      robot_id: z.string().min(1),
      connected: z.boolean(),
      sim_pose_live: z.boolean(),
      cmd_subscribed: z.boolean(),
      pose_age_s: z.number().finite().nullable(),
      control_mode: z.enum(["idle", "autonomous", "manual"]),
      linear_x: z.number().finite(),
      angular_z: z.number().finite(),
      speed_mps: z.number().finite(),
      steering_rad: z.number().finite(),
      reverse: z.boolean(),
      maneuvering: z.boolean(),
      goal_station: z.string().nullable(),
      goal_distance_m: z.number().finite().nullable(),
      manual_lease_expires_at: timestamp.nullable(),
      initial_pose: initialPoseSchema.optional(),
      trail: z.array(
        z.object({
          x: z.number().finite(),
          y: z.number().finite(),
          theta: z.number().finite(),
        }),
      ),
    }),
  ),
  updated_at: timestamp,
});
export type BackendWorld = z.infer<typeof backendWorldSchema>;

export function createWorldProjector(
  bounds: { min_x: number; max_x: number; min_y: number; max_y: number },
  viewWidth = 800,
  viewHeight = 420,
  padX = 56,
  padY = 44,
) {
  const spanX = Math.max(1, bounds.max_x - bounds.min_x);
  const spanY = Math.max(1, bounds.max_y - bounds.min_y);
  const scale = Math.min(
    (viewWidth - padX * 2) / spanX,
    (viewHeight - padY * 2) / spanY,
  );
  const offsetX = (viewWidth - spanX * scale) / 2;
  const offsetY = (viewHeight - spanY * scale) / 2;
  return {
    scale,
    toSvg: (x: number, y: number) => ({
      x: offsetX + (x - bounds.min_x) * scale,
      y: viewHeight - offsetY - (y - bounds.min_y) * scale,
    }),
    fromSvg: (svgX: number, svgY: number) => ({
      x: bounds.min_x + (svgX - offsetX) / scale,
      y: bounds.min_y + (viewHeight - offsetY - svgY) / scale,
    }),
  };
}

export function adaptRobot(raw: BackendRobot, receivedAt = Date.now()): Robot {
  return {
    robot_id: raw.robot_id,
    name: raw.robot_id,
    connected: raw.connected,
    status: raw.connected ? raw.state : "offline",
    pose: worldToMap(raw.pose),
    worldPose: raw.pose,
    battery: null,
    heartbeat_at: raw.updated_at,
    // updated_at is a state/pose update, not an idle heartbeat in the mock adapter.
    api_received_at: new Date(receivedAt).toISOString(),
  };
}

export function adaptTask(
  raw: BackendTask,
  origin?: Mission["origin"],
): Mission {
  const opposite: StationId =
    raw.destination === "station_a" ? "station_b" : "station_a";
  return {
    task_id: raw.task_id,
    robot_id: raw.robot_id,
    destination: raw.destination,
    origin: origin ?? worldToMap(WORLD_STATIONS[opposite]),
    status: raw.state,
    progress: Math.round(raw.progress * 100),
    created_at: raw.created_at,
    updated_at: raw.updated_at,
    started_at: raw.started_at ?? undefined,
    finished_at: raw.finished_at ?? undefined,
    error: raw.error ?? undefined,
  };
}

export function normalizeBackendUrl(value: string) {
  const url = new URL(value.trim());
  if (
    !["http:", "https:"].includes(url.protocol) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  )
    throw new Error(
      "Use an HTTP(S) server URL without credentials, query strings or fragments.",
    );
  if (/\/api(?:\/v1)?\/?$/.test(url.pathname))
    throw new Error("Enter the server base URL only, without /api or /api/v1.");
  return url.toString().replace(/\/+$/, "");
}
