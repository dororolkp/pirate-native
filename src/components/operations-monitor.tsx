import { useMemo } from "react";
import { Animated, Text, View } from "react-native";
import { Activity, CheckCircle2, Radio, Timer } from "lucide-react-native";
import type { FleetController } from "../hooks/use-fleet";
import { useEntranceMotion } from "../hooks/use-entrance-motion";
import { activeMission, dispatchError } from "../lib/fleet-domain";
import { ROBOT_CAPABILITY_ROADMAP, throughputMetrics } from "../lib/operations";
import { Badge, colors, maximalist, Panel, s } from "./ui";

export function OperationsMonitor({ fleet }: { fleet: FleetController }) {
  const motion = useEntranceMotion();
  const snapshot = fleet.snapshot;
  const stats = useMemo(
    () => throughputMetrics(snapshot?.missions ?? [], fleet.now),
    [snapshot?.missions, fleet.now],
  );
  if (!snapshot) return null;
  const task = activeMission(snapshot);
  const latest = task ?? snapshot.missions[0];
  const telemetry = snapshot.world?.telemetry[snapshot.robot.robot_id];
  const elapsed = task?.started_at
    ? Math.max(0, (fleet.now - Date.parse(task.started_at)) / 1000)
    : null;
  const issue = fleet.connectionError
    ? "API connection needs attention."
    : dispatchError(snapshot, "station_b", fleet.now);
  const receipt = Date.parse(
    snapshot.robot.api_received_at ?? snapshot.robot.heartbeat_at,
  );
  const receiptAge = Number.isFinite(receipt)
    ? Math.max(0, (fleet.now - receipt) / 1000).toFixed(1)
    : "unknown";
  const stages = [
    {
      label: "Connected",
      done: snapshot.robot.connected && !fleet.connectionError,
    },
    { label: "Accepted", done: Boolean(latest) },
    { label: "Moving", done: Boolean(latest?.started_at) },
    { label: "Arrived", done: latest?.status === "completed" },
  ];
  return (
    <Animated.View style={motion}>
      <Panel
        title="Mission operations"
        subtitle="Authoritative telemetry, clear milestones, and measured delivery output."
      >
        <View style={s.body}>
          <View style={[s.row, { justifyContent: "space-between" }]}>
            <Badge
              label={
                !fleet.isLive
                  ? "PRACTICE DATA"
                  : snapshot.world?.adapter === "gazebo"
                    ? "GAZEBO ADAPTER"
                    : snapshot.world?.adapter === "mock"
                      ? "MOCK ADAPTER"
                      : "API / ADAPTER UNREPORTED"
              }
              tone={!fleet.isLive ? "orange" : "neutral"}
            />
            <Text style={s.caption}>
              {snapshot.transport?.mode === "stream"
                ? "Streaming + read reconciliation"
                : "Polling telemetry"}
            </Text>
          </View>
          <View style={[s.row, { alignItems: "stretch", gap: 10 }]}>
            {stages.map(({ label, done }, index) => (
              <View
                key={label}
                style={{
                  flexGrow: 1,
                  flexBasis: 110,
                  gap: 8,
                  padding: 14,
                  borderRadius: 14,
                  borderWidth: 1,
                  borderColor: done ? colors.green : colors.border,
                  backgroundColor: done ? "#edf9f1" : "#faf8ff",
                }}
              >
                <View style={s.row}>
                  <CheckCircle2
                    size={17}
                    color={done ? colors.green : colors.muted}
                  />
                  <Text style={s.label}>
                    {index + 1}. {label}
                  </Text>
                </View>
                <Text style={s.caption}>
                  {done ? "Observed" : "Not yet observed"}
                </Text>
              </View>
            ))}
          </View>
          <View style={[s.row, { gap: 20 }]}>
            <View style={{ flex: 1, minWidth: 180, gap: 8 }}>
              <Text style={s.label}>CURRENT MISSION</Text>
              <Text selectable style={s.text}>
                {task
                  ? `${task.task_id} / ${task.status}`
                  : latest
                    ? `Latest task: ${latest.status}`
                    : "Ready for the first delivery"}
              </Text>
              {task && (
                <>
                  <View
                    accessibilityRole="progressbar"
                    accessibilityLabel="Mission progress"
                    accessibilityValue={{
                      min: 0,
                      max: 100,
                      now: task.progress,
                    }}
                    style={{
                      height: 10,
                      borderRadius: 8,
                      backgroundColor: colors.border,
                      overflow: "hidden",
                    }}
                  >
                    <View
                      style={{
                        width: `${task.progress}%`,
                        height: "100%",
                        backgroundColor: maximalist.violet,
                      }}
                    />
                  </View>
                  <Text style={s.caption}>
                    {task.progress}% reported
                    {elapsed === null
                      ? ""
                      : ` / ${elapsed.toFixed(0)}s elapsed`}
                    {telemetry?.goal_distance_m == null
                      ? ""
                      : ` / ${telemetry.goal_distance_m.toFixed(2)}m to goal`}
                  </Text>
                </>
              )}
              <Text style={s.caption}>
                {issue ?? "Ready for an A/B navigation command."} Progress is
                not an ETA or a collision-free route guarantee.
              </Text>
            </View>
            <View style={{ flex: 1, minWidth: 180, gap: 8 }}>
              <Text style={s.label}>CONNECTION EVIDENCE</Text>
              <View style={s.row}>
                <Radio size={16} color={colors.muted} />
                <Text style={s.caption}>
                  Last valid robot receipt: {receiptAge}s ago
                </Text>
              </View>
              <Text style={s.caption}>
                Read latency:{" "}
                {snapshot.transport?.latencyMs == null
                  ? "not measured"
                  : `${snapshot.transport.latencyMs}ms`}
                {" / "}Failed reads: {snapshot.transport?.failures ?? 0}
              </Text>
              <Text selectable style={s.caption}>
                Source pose timestamp: {snapshot.robot.heartbeat_at}
              </Text>
              <Text style={s.caption}>
                {snapshot.robot.worldPose
                  ? `World pose: ${snapshot.robot.worldPose.x.toFixed(2)}, ${snapshot.robot.worldPose.y.toFixed(2)}m / heading ${snapshot.robot.worldPose.theta.toFixed(2)}rad`
                  : "Local practice coordinates; not simulator metres."}
              </Text>
            </View>
          </View>
          <View style={s.separator} />
          <View style={[s.row, { alignItems: "stretch" }]}>
            {[
              {
                icon: Activity,
                label: "Completed / rolling hour",
                value: `${stats.completedPerHour}`,
                note: "Observed finish timestamps",
              },
              {
                icon: Timer,
                label: "P95 travel duration",
                value:
                  stats.p95Seconds === null
                    ? "No sample"
                    : `${stats.p95Seconds.toFixed(1)}s`,
                note: `${stats.sampleSize} completions in the last hour`,
              },
              {
                icon: Timer,
                label: "Mean queue wait",
                value:
                  stats.averageQueueSeconds === null
                    ? "No sample"
                    : `${stats.averageQueueSeconds.toFixed(1)}s`,
                note: "Loaded tasks with valid start times",
              },
            ].map(({ icon: Icon, label, value, note }) => (
              <View
                key={label}
                style={{
                  flex: 1,
                  minWidth: 180,
                  padding: 16,
                  borderRadius: 16,
                  backgroundColor: "#f7f4ff",
                  gap: 8,
                }}
              >
                <View style={s.row}>
                  <Icon size={17} color={maximalist.violet} />
                  <Text style={s.label}>{label}</Text>
                </View>
                <Text style={[s.panelTitle, { fontSize: 26 }]}>{value}</Text>
                <Text style={s.caption}>{note}</Text>
              </View>
            ))}
          </View>
          <Text style={s.caption}>
            {stats.historyLimited
              ? "History is capped at 200 tasks; these results may undercount the hour. "
              : ""}
            {fleet.isLive ? "Backend-observed" : "Seeded/demo"} results only. No
            autonomous speed tuning is applied by this dashboard.
          </Text>
        </View>
      </Panel>
    </Animated.View>
  );
}

export function RobotCapabilityRoadmap() {
  return (
    <Panel
      title="Robot capability roadmap"
      subtitle="Different robots need different interfaces. Monitoring comes before motion control."
    >
      <View style={s.body}>
        {ROBOT_CAPABILITY_ROADMAP.map((entry) => (
          <View
            key={entry.type}
            style={{
              padding: 14,
              borderWidth: 1,
              borderColor: colors.border,
              borderRadius: 14,
              gap: 8,
            }}
          >
            <View style={[s.row, { justifyContent: "space-between" }]}>
              <Text style={s.panelTitle}>{entry.type}</Text>
              <Badge
                label={entry.status}
                tone={entry.status === "Research only" ? "orange" : "neutral"}
              />
            </View>
            <Text style={s.text}>{entry.capability}</Text>
            <Text style={s.caption}>{entry.detail}</Text>
          </View>
        ))}
        <Text style={s.caption}>
          This is an interface proposal, not a registry of connected robots.
          Arms, drones and humanoids do not receive the mobile robot&apos;s
          navigation or driving commands.
        </Text>
      </View>
    </Panel>
  );
}
