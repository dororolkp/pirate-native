import type {
  BackendRobot,
  BackendTask,
  BackendWorld,
} from "../../src/lib/backend-contract";

export function backendRobot(): BackendRobot {
  return {
    robot_id: "robot_01",
    connected: true,
    state: "idle",
    current_task_id: null,
    pose: { x: -4, y: 0, theta: 0 },
    updated_at: new Date().toISOString(),
  };
}
export function backendTask(overrides: Partial<BackendTask> = {}): BackendTask {
  const time = new Date().toISOString();
  return {
    task_id: "t_01",
    robot_id: "robot_01",
    destination: "station_b",
    state: "running",
    progress: 0.2,
    error: null,
    created_at: time,
    updated_at: time,
    started_at: time,
    finished_at: null,
    ...overrides,
  };
}

export function backendWorld(): BackendWorld {
  return {
    adapter: "gazebo",
    world: "shapes",
    frame: "world",
    units: "meters",
    bounds: { min_x: -18, max_x: 4, min_y: -6, max_y: 9 },
    stations: {
      station_a: { id: "station_a", label: "Station A", x: -4, y: 0, theta: 0 },
      station_b: {
        id: "station_b",
        label: "Station B",
        x: -14,
        y: 6,
        theta: 0,
      },
    },
    vehicle: {
      robot_id: "robot_01",
      model: "hatchback_blue",
      length_m: 4,
      width_m: 1.86,
      body_offset_x_m: 0.3435,
      wheelbase_m: 2.5165,
      wheel_separation_m: 1.57,
      max_steering_rad: 0.45,
      max_speed_mps: 2,
      min_speed_mps: 0.2,
      goal_tolerance_m: 1,
      command_topic: "/model/hatchback_blue/cmd_vel",
      pose_topic: "/world/shapes/pose/info",
    },
    obstacles: [],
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
        trail: [],
      },
    },
    updated_at: new Date().toISOString(),
  };
}
