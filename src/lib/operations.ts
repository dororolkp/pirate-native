import { FleetSnapshot, Mission, missionDuration } from "./fleet-domain";

/** Observed rolling-hour output, not an extrapolated fleet capacity estimate. */
export function throughputMetrics(missions: Mission[], now: number) {
  const cutoff = now - 3_600_000;
  const completed = missions.filter((mission) => {
    const finished = Date.parse(mission.finished_at ?? "");
    return (
      mission.status === "completed" && finished >= cutoff && finished <= now
    );
  });
  const durations = completed
    .map(missionDuration)
    .filter((value): value is number => value !== null)
    .sort((a, b) => a - b);
  const queued = missions
    .filter((mission) => mission.started_at)
    .map(
      (mission) =>
        (Date.parse(mission.started_at!) - Date.parse(mission.created_at)) /
        1000,
    )
    .filter((value) => Number.isFinite(value) && value >= 0);
  return {
    completedPerHour: completed.length,
    sampleSize: durations.length,
    p95Seconds: durations.length
      ? durations[Math.max(0, Math.ceil(durations.length * 0.95) - 1)]
      : null,
    averageQueueSeconds: queued.length
      ? queued.reduce((sum, value) => sum + value, 0) / queued.length
      : null,
    historyLimited: missions.length >= 200,
  };
}

export function manualDriveError(snapshot: FleetSnapshot, now: number) {
  if (!snapshot.world)
    return "This backend does not advertise the world/leased-driving extension.";
  if (!snapshot.robot.connected || snapshot.robot.status === "offline")
    return "Robot is disconnected.";
  const receipt = Date.parse(
    snapshot.robot.api_received_at ?? snapshot.robot.heartbeat_at,
  );
  if (!Number.isFinite(receipt) || Math.abs(now - receipt) > 10_000)
    return "Wait for fresh robot telemetry.";
  if (
    snapshot.robot.status === "busy" ||
    snapshot.missions.some((mission) =>
      ["queued", "running"].includes(mission.status),
    )
  )
    return "Finish or cancel autonomous work before manual driving.";
  const telemetry = snapshot.world.telemetry[snapshot.robot.robot_id];
  if (snapshot.world.adapter === "gazebo") {
    const age = now - Date.parse(snapshot.world.updated_at);
    if (
      !telemetry?.connected ||
      !telemetry.sim_pose_live ||
      !telemetry.cmd_subscribed ||
      telemetry.pose_age_s === null ||
      telemetry.pose_age_s > 1 ||
      !Number.isFinite(age) ||
      Math.abs(age) > 10_000
    )
      return "Wait for fresh simulator poses and a command subscriber.";
  }
  return null;
}

export const ROBOT_CAPABILITY_ROADMAP = [
  {
    type: "Mobile robot",
    capability: "A/B navigation and 2D pose",
    status: "Current integration",
    detail: "The backend owns steering, task exclusivity and stopping.",
  },
  {
    type: "Robotic arm",
    capability: "Joint-state monitoring",
    status: "Research only",
    detail: "Needs joint names, units, limits and a dedicated arm adapter.",
  },
  {
    type: "Drone",
    capability: "3D position monitoring",
    status: "Research only",
    detail: "Needs altitude, coordinate frame and a flight-specific adapter.",
  },
  {
    type: "Humanoid",
    capability: "Basic status monitoring",
    status: "Research only",
    detail: "Needs a model-specific status and safety interface.",
  },
] as const;
