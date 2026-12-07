import { useCallback, useEffect, useRef, useState } from "react";
import { AppState, Platform, Pressable, Text, View } from "react-native";
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Square,
} from "lucide-react-native";
import {
  GAZEBO_PROFILE,
  previewDrive,
  DriveAction,
} from "../lib/gazebo-contract";
import { useFleet } from "../hooks/use-fleet";
import { activeMission, isStale } from "../lib/fleet-domain";
import { manualDriveError } from "../lib/operations";
import { Badge, Button, colors, Panel, s } from "./ui";

const LEASE_MS = 300;
const DRIVE_TICK_MS = 100;

function computeCommandFromKeys(
  keys: Set<DriveAction>,
  speed: number,
  wheelbase: number,
  steeringLimit: number,
) {
  if (keys.size === 0 || keys.has("stop")) {
    return {
      action: "stop" as DriveAction,
      linear_x: 0,
      angular_z: 0,
      steering: 0,
    };
  }
  const hasFwd = keys.has("forward");
  const hasRev = keys.has("reverse");
  const hasLeft = keys.has("left");
  const hasRight = keys.has("right");

  const steerDir = (hasLeft ? 1 : 0) - (hasRight ? 1 : 0);
  let moveDir = (hasFwd ? 1 : 0) - (hasRev ? 1 : 0);
  if (steerDir !== 0 && moveDir === 0) {
    moveDir = 1;
  }

  const linear_x = moveDir * speed;
  const steering = steerDir * steeringLimit;
  const angular_z = (linear_x * Math.tan(steering)) / wheelbase;

  let action: DriveAction = "stop";
  if (moveDir > 0 && steerDir === 0) action = "forward";
  else if (moveDir < 0 && steerDir === 0) action = "reverse";
  else if (steerDir > 0) action = "left";
  else if (steerDir < 0) action = "right";

  return { action, linear_x, angular_z, steering };
}

export function GazeboDrivingLab() {
  const fleet = useFleet();
  const [speed, setSpeed] = useState(1);
  const [action, setAction] = useState<DriveAction>("stop");
  const [liveCmd, setLiveCmd] = useState({
    action: "stop" as DriveAction,
    linear_x: 0,
    angular_z: 0,
  });
  const [keyboard, setKeyboard] = useState(false);
  const [sequence, setSequence] = useState(0);

  const live = fleet.isLive;
  const snapshot = fleet.snapshot;
  const worldState = snapshot?.world;
  const hasDrivingExtension = Boolean(worldState);
  const robot = snapshot?.robot;
  const telemetry = robot ? worldState?.telemetry[robot.robot_id] : undefined;
  const task = snapshot ? activeMission(snapshot) : undefined;
  const online = Boolean(
    robot &&
    robot.connected &&
    !isStale(robot, fleet.now) &&
    !fleet.connectionError,
  );
  const driveIssue = snapshot
    ? manualDriveError(snapshot, fleet.now)
    : "Waiting for telemetry.";
  const liveReady = live && online && !fleet.pending && !driveIssue;

  const wheelbase = worldState?.vehicle.wheelbase_m ?? GAZEBO_PROFILE.wheelbase;
  const steeringLimit =
    worldState?.vehicle.max_steering_rad ?? GAZEBO_PROFILE.steeringLimit;
  const maxSpeed = worldState?.vehicle.max_speed_mps ?? GAZEBO_PROFILE.maxSpeed;
  const modelName = worldState?.vehicle.model ?? GAZEBO_PROFILE.model;
  const worldName = worldState?.world ?? GAZEBO_PROFILE.world;
  const commandTopic =
    worldState?.vehicle.command_topic ?? GAZEBO_PROFILE.commandTopic;

  const heldKeysRef = useRef<Set<DriveAction>>(new Set());
  const pointerActionRef = useRef<DriveAction | null>(null);
  const seqRef = useRef(0);
  const wasSendingRef = useRef(false);
  const liveReadyRef = useRef(liveReady);
  const driveRef = useRef(fleet.drive);
  const stopRobotRef = useRef(fleet.stopRobot);

  useEffect(() => {
    liveReadyRef.current = liveReady;
    driveRef.current = fleet.drive;
    stopRobotRef.current = fleet.stopRobot;
  }, [liveReady, fleet.drive, fleet.stopRobot]);

  const syncActiveCommand = useCallback(() => {
    const active = new Set<DriveAction>(heldKeysRef.current);
    if (pointerActionRef.current) active.add(pointerActionRef.current);
    const computed = computeCommandFromKeys(
      active,
      speed,
      wheelbase,
      steeringLimit,
    );
    setAction(computed.action);
    setLiveCmd({
      action: computed.action,
      linear_x: computed.linear_x,
      angular_z: computed.angular_z,
    });
    return computed;
  }, [speed, wheelbase, steeringLimit]);

  const stop = useCallback(
    (sendStop = false) => {
      heldKeysRef.current.clear();
      pointerActionRef.current = null;
      setAction("stop");
      setLiveCmd({ action: "stop", linear_x: 0, angular_z: 0 });
      if (
        live &&
        (wasSendingRef.current || (sendStop && hasDrivingExtension))
      ) {
        wasSendingRef.current = false;
        void stopRobotRef.current();
      }
    },
    [live, hasDrivingExtension],
  );
  const sendPulse = useCallback(
    (computed: { linear_x: number; angular_z: number }) => {
      wasSendingRef.current = true;
      void driveRef
        .current({
          linear_x: computed.linear_x,
          angular_z: computed.angular_z,
          lease_ms: LEASE_MS,
          sequence: seqRef.current,
        })
        .then((ok) => {
          if (!ok) {
            heldKeysRef.current.clear();
            pointerActionRef.current = null;
            setAction("stop");
            setLiveCmd({ action: "stop", linear_x: 0, angular_z: 0 });
            if (wasSendingRef.current) {
              wasSendingRef.current = false;
              void stopRobotRef.current();
            }
          }
        });
    },
    [],
  );

  // Deadman command loop in live mode
  useEffect(() => {
    if (!live) return;
    const timer = setInterval(() => {
      const active = new Set<DriveAction>(heldKeysRef.current);
      if (pointerActionRef.current) active.add(pointerActionRef.current);
      const computed = computeCommandFromKeys(
        active,
        speed,
        wheelbase,
        steeringLimit,
      );
      if (computed.action === "stop" || !liveReadyRef.current) {
        if (!liveReadyRef.current) {
          heldKeysRef.current.clear();
          pointerActionRef.current = null;
        }
        if (wasSendingRef.current) {
          wasSendingRef.current = false;
          void stopRobotRef.current();
        }
        return;
      }
      seqRef.current += 1;
      setSequence(seqRef.current);
      sendPulse(computed);
    }, DRIVE_TICK_MS);
    return () => {
      clearInterval(timer);
      if (wasSendingRef.current) {
        wasSendingRef.current = false;
        void stopRobotRef.current();
      }
    };
  }, [live, speed, wheelbase, steeringLimit, sendPulse]);

  useEffect(() => {
    if (Platform.OS !== "web") return;
    const blur = () => {
      if (!wasSendingRef.current && !pointerActionRef.current) return;
      heldKeysRef.current.clear();
      pointerActionRef.current = null;
      setAction("stop");
      setLiveCmd({ action: "stop", linear_x: 0, angular_z: 0 });
      if (wasSendingRef.current) {
        wasSendingRef.current = false;
        void stopRobotRef.current();
      }
    };
    const visibility = () => {
      if (document.hidden) blur();
    };
    window.addEventListener("blur", blur);
    document.addEventListener("visibilitychange", visibility);
    return () => {
      window.removeEventListener("blur", blur);
      document.removeEventListener("visibilitychange", visibility);
    };
  }, []);

  useEffect(() => {
    const listener = AppState.addEventListener("change", (state) => {
      if (state !== "active") {
        stop(true);
        setKeyboard(false);
      }
    });
    return () => listener.remove();
  }, [stop]);

  useEffect(() => {
    if (Platform.OS !== "web" || !keyboard) return;
    const keys: Record<string, DriveAction> = {
      ArrowUp: "forward",
      ArrowDown: "reverse",
      ArrowLeft: "left",
      ArrowRight: "right",
      w: "forward",
      W: "forward",
      s: "reverse",
      S: "reverse",
      a: "left",
      A: "left",
      d: "right",
      D: "right",
    };
    const down = (event: KeyboardEvent) => {
      if (
        (event.target as HTMLElement)?.closest(
          "input, textarea, select, [role=dialog]",
        )
      )
        return;
      const mapped = keys[event.key];
      if (event.repeat) return;
      if (mapped || event.key === " " || event.key === "Escape") {
        event.preventDefault();
        if (!mapped) {
          stop(true);
          return;
        }
        heldKeysRef.current.add(mapped);
        seqRef.current += 1;
        setSequence(seqRef.current);
        const computed = syncActiveCommand();
        if (live && liveReadyRef.current && computed.action !== "stop") {
          sendPulse(computed);
        }
      }
    };
    const up = (event: KeyboardEvent) => {
      const mapped = keys[event.key];
      if (!mapped) return;
      heldKeysRef.current.delete(mapped);
      const computed = syncActiveCommand();
      if (computed.action === "stop" && live && wasSendingRef.current) {
        wasSendingRef.current = false;
        void stopRobotRef.current();
      }
    };
    const loseFocus = () => {
      stop(true);
      setKeyboard(false);
    };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", loseFocus);
    document.addEventListener("visibilitychange", loseFocus);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      window.removeEventListener("blur", loseFocus);
      document.removeEventListener("visibilitychange", loseFocus);
      stop(true);
    };
  }, [keyboard, live, stop, syncActiveCommand, sendPulse]);

  const previewCommand = previewDrive(action, speed, sequence);

  const handlePadPressIn = (value: DriveAction) => {
    if (value === "stop") {
      stop(true);
      return;
    }
    pointerActionRef.current = value;
    seqRef.current += 1;
    setSequence(seqRef.current);
    const computed = syncActiveCommand();
    if (live && liveReady) {
      sendPulse(computed);
    }
  };

  const handlePadRelease = () => {
    pointerActionRef.current = null;
    const computed = syncActiveCommand();
    if (computed.action === "stop" && live && wasSendingRef.current) {
      wasSendingRef.current = false;
      void fleet.stopRobot();
    }
  };

  const speedOptions = [0.2, 0.5, 1, 1.5, 2].filter(
    (v) => v <= maxSpeed + 0.01,
  );

  return (
    <Panel
      title="Gazebo driving lab"
      subtitle={
        live
          ? `Live deadman-leased driving (${LEASE_MS} ms watchdog) via backend API.`
          : "Local command preview only. No simulator connection or network commands."
      }
    >
      <View style={s.body}>
        <View style={s.row}>
          <Badge
            label={
              live
                ? online
                  ? worldState?.adapter === "gazebo"
                    ? "GAZEBO LIVE"
                    : "MOCK LIVE"
                  : "ROBOT OFFLINE"
                : "BACKEND IDLE"
            }
            tone={live ? (online ? "green" : "red") : "orange"}
          />
          <Badge
            label={
              live
                ? `${worldName.toUpperCase()} / ${modelName.toUpperCase()}`
                : "GAZEBO HARMONIC / SIM 8"
            }
          />
          {live && telemetry && (
            <Badge
              label={`MODE: ${telemetry.control_mode.toUpperCase()}`}
              tone={telemetry.control_mode === "manual" ? "orange" : "neutral"}
            />
          )}
        </View>
        <Text style={s.text}>
          {live
            ? `${modelName} in ${worldName} world`
            : "Blue hatchback / shapes world"}
        </Text>
        <Text style={s.caption}>
          {live
            ? task
              ? `Manual driving is locked while autonomous mission ${task.task_id} is active. Cancel or wait for completion to drive manually.`
              : online
                ? (driveIssue ??
                  "Hold buttons or enable keyboard (Arrow keys / WASD, including combos like Down+Left for reverse-turn). Release or lose focus to request a stop.")
                : "Waiting for Gazebo simulator pose stream and cmd_vel subscriber before accepting live drive commands."
            : "Hold a direction to inspect its velocity command. Release to clear it. Left/right preview forward turning arcs, not sideways movement."}
        </Text>
        <View
          style={{
            padding: 20,
            borderRadius: 18,
            backgroundColor: live ? "#eef6ff" : "#eff4ff",
            gap: 12,
          }}
        >
          <Text style={[s.label, { color: "#415da5" }]}>
            {live ? "LIVE COMMAND PAD" : "COMMAND PAD"}
          </Text>
          <View style={[s.row, { justifyContent: "center" }]}>
            {(
              [
                [
                  "forward",
                  live ? "Drive forward" : "Preview forward",
                  ArrowUp,
                ],
                [
                  "left",
                  live ? "Drive left arc" : "Preview left arc",
                  ArrowLeft,
                ],
                ["stop", live ? "Stop robot" : "Clear driving preview", Square],
                [
                  "right",
                  live ? "Drive right arc" : "Preview right arc",
                  ArrowRight,
                ],
                [
                  "reverse",
                  live ? "Drive reverse" : "Preview reverse",
                  ArrowDown,
                ],
              ] as const
            ).map(([value, label, Icon]) => {
              const disabled = live && value !== "stop" && !liveReady;
              return (
                <Pressable
                  key={value}
                  disabled={disabled}
                  accessibilityRole="button"
                  accessibilityLabel={label}
                  accessibilityHint={
                    live
                      ? "Hold to send deadman-leased drive commands to the backend. Release to stop."
                      : "Hold to preview. Release to clear. Nothing is sent to Gazebo."
                  }
                  accessibilityState={{ selected: action === value, disabled }}
                  onPressIn={() => handlePadPressIn(value)}
                  onPressOut={handlePadRelease}
                  onPress={() => {
                    if (value === "stop") stop(true);
                  }}
                  onBlur={handlePadRelease}
                  style={{
                    minWidth: 58,
                    minHeight: 58,
                    padding: 15,
                    borderRadius: 16,
                    backgroundColor:
                      value === "stop" && live
                        ? "#dc2626"
                        : action === value
                          ? "#443c91"
                          : "white",
                    borderWidth: 1,
                    borderColor:
                      value === "stop" && live ? "#991b1b" : "#c8d3ef",
                    alignItems: "center",
                    opacity: disabled ? 0.45 : 1,
                  }}
                >
                  <Icon
                    size={24}
                    color={
                      (value === "stop" && live) || action === value
                        ? "white"
                        : "#443c91"
                    }
                  />
                  <Text
                    style={{
                      color:
                        (value === "stop" && live) || action === value
                          ? "white"
                          : "#443c91",
                      fontSize: 10,
                      marginTop: 5,
                    }}
                  >
                    {value}
                  </Text>
                </Pressable>
              );
            })}
          </View>
          <Text
            accessibilityLiveRegion="polite"
            style={[s.text, { textAlign: "center" }]}
          >
            {live
              ? `Live cmd: ${liveCmd.action} / ${liveCmd.linear_x.toFixed(2)} m/s / ${liveCmd.angular_z.toFixed(3)} rad/s`
              : `Preview: ${action} / ${previewCommand.linear_x.toFixed(2)} m/s / ${previewCommand.angular_z.toFixed(3)} rad/s`}
          </Text>
          {live && robot?.worldPose && (
            <Text style={[s.caption, { textAlign: "center" }]}>
              Car pose: x {robot.worldPose.x.toFixed(2)} m, y{" "}
              {robot.worldPose.y.toFixed(2)} m, θ{" "}
              {robot.worldPose.theta.toFixed(2)} rad
              {telemetry
                ? ` · actual ${telemetry.linear_x.toFixed(2)} m/s`
                : ""}
            </Text>
          )}
        </View>
        <Text style={s.label}>REQUESTED SPEED</Text>
        <View style={s.row}>
          {speedOptions.map((value) => (
            <Button
              key={value}
              label={`${value.toFixed(1)} m/s`}
              selected={speed === value}
              onPress={() => {
                stop(false);
                setSpeed(value);
              }}
            />
          ))}
        </View>
        {Platform.OS === "web" && (
          <Button
            label={
              keyboard ? "Disable driving keyboard" : "Enable driving keyboard"
            }
            selected={keyboard}
            disabled={live && !liveReady && !keyboard}
            onPress={() => {
              stop(true);
              setKeyboard(!keyboard);
            }}
          />
        )}
        <Text style={s.caption}>
          {live
            ? "Keyboard driving is opt-in: Arrow keys or WASD (combine Up/Down + Left/Right to steer), Space or Escape to stop. Focus loss immediately stops the car."
            : "Keyboard preview is opt-in: arrows, Space or Escape to clear. Focus loss clears the preview. Touch buttons and standard keyboard activation also work."}
        </Text>
        <View
          style={{
            borderRadius: 14,
            padding: 16,
            backgroundColor: live ? "#ecfdf5" : "#fff4de",
            gap: 6,
          }}
        >
          <Text
            style={[
              s.text,
              {
                fontWeight: "700",
                color: live ? colors.green : "#765015",
              },
            ]}
          >
            {live
              ? worldState
                ? `Backend leased-driving extension (${LEASE_MS} ms requested lease)`
                : "Leased manual driving is unavailable on this backend"
              : "Not a live controller or emergency stop"}
          </Text>
          <Text style={[s.caption, { color: live ? "#166534" : "#765015" }]}>
            {live
              ? "The extended backend enforces a deadman lease. The client allows one bounded pulse at a time, drops overlapping pulses, and requests a stop after failures or focus loss. Network timing cannot guarantee physical stopping. This is not a certified E-stop."
              : "The future backend must own control leases, stale-telemetry guards and a deadman timeout. A browser closing cannot guarantee a safe stop."}
          </Text>
        </View>
        <Text selectable style={s.caption}>
          {live
            ? `Active topic: ${commandTopic}`
            : `Prepared topic: ${commandTopic}`}
        </Text>
        {live ? (
          <Button
            label="Request robot stop"
            danger
            disabled={!worldState}
            onPress={() => stop(true)}
          />
        ) : (
          <Button
            label="Connect Gazebo (coming later)"
            disabled
            onPress={() => {}}
          />
        )}
      </View>
    </Panel>
  );
}
