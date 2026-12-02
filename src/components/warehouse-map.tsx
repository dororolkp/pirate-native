import { useState } from "react";
import {
  GestureResponderEvent,
  LayoutChangeEvent,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import Svg, {
  Circle,
  ClipPath,
  Defs,
  Ellipse,
  G,
  Line,
  Path,
  Pattern,
  Polygon,
  Polyline,
  Rect,
  Text as SvgText,
} from "react-native-svg";
import {
  Crosshair,
  Layers,
  LocateFixed,
  MapPin,
  Maximize2,
  Minus,
  Plus,
  RotateCcw,
  SlidersHorizontal,
} from "lucide-react-native";
import {
  activeMission,
  FleetSnapshot,
  isStale,
  StationId,
  STATIONS,
  WorldObstacle,
} from "../lib/fleet-domain";
import type { StationCoordinates } from "../lib/fleet-service";
import { Badge, Button, colors, Panel, s } from "./ui";
import {
  createWorldProjector,
  WORLD_BOUNDS,
  WORLD_STATIONS,
  worldToMap,
} from "../lib/backend-contract";

const LIVE_WIDTH = 800;
const LIVE_HEIGHT = 460;
const DEMO_WIDTH = 800;
const DEMO_HEIGHT = 390;

const DEFAULT_LIVE_BOUNDS = {
  min_x: -20,
  max_x: 20,
  min_y: -12,
  max_y: 12,
};

const DEFAULT_GROUND_PLANE = {
  min_x: -50,
  max_x: 50,
  min_y: -50,
  max_y: 50,
};

function chooseGridStep(spanMeters: number) {
  if (spanMeters <= 24) return 2;
  if (spanMeters <= 52) return 4;
  return 10;
}

function chooseScaleBarMeters(scalePxPerMeter: number) {
  if (scalePxPerMeter >= 18) return 2;
  if (scalePxPerMeter >= 8) return 5;
  return 10;
}

function formatHeadingDeg(rad: number) {
  const deg = (rad * 180) / Math.PI;
  const rounded = Math.abs(deg) < 0.5 ? 0 : deg;
  return `${rounded > 0 ? "+" : ""}${rounded.toFixed(0)}°`;
}

function renderObstacle(
  obstacle: WorldObstacle,
  scale: number,
  svgPos: { x: number; y: number },
  showLabels: boolean,
) {
  const rotDeg = (-obstacle.pose.yaw * 180) / Math.PI;
  const fill = obstacle.color;
  const dims = obstacle.dimensions;
  let shapeNode: React.ReactNode = null;
  let labelOffsetX = 14;

  if (obstacle.shape === "box") {
    const w = Math.max(4, (dims.size_x ?? 1) * scale);
    const h = Math.max(4, (dims.size_y ?? 1) * scale);
    labelOffsetX = Math.max(w, h) / 2 + 8;
    shapeNode = (
      <G transform={`rotate(${rotDeg})`}>
        <Rect
          x={-w / 2}
          y={-h / 2}
          width={w}
          height={h}
          rx={Math.min(3, w * 0.25)}
          fill={fill}
          fillOpacity={0.85}
          stroke="#1f2937"
          strokeWidth={1.2}
        />
        {w > 8 && (
          <Rect
            x={-w / 2 + 3}
            y={-h / 2 + 3}
            width={Math.max(2, w - 6)}
            height={Math.max(2, h - 6)}
            rx={1.5}
            fill="none"
            stroke="#ffffff"
            strokeOpacity={0.4}
            strokeWidth={1}
          />
        )}
      </G>
    );
  } else if (obstacle.shape === "ellipsoid") {
    const rx = Math.max(2.5, (dims.rx ?? 0.25) * scale);
    const ry = Math.max(3, (dims.ry ?? 0.35) * scale);
    labelOffsetX = Math.max(rx, ry) + 8;
    shapeNode = (
      <G transform={`rotate(${rotDeg})`}>
        <Ellipse
          rx={rx}
          ry={ry}
          fill={fill}
          fillOpacity={0.85}
          stroke="#1f2937"
          strokeWidth={1.2}
        />
        <Ellipse
          cx={-rx * 0.25}
          cy={-ry * 0.25}
          rx={rx * 0.35}
          ry={ry * 0.35}
          fill="#ffffff"
          fillOpacity={0.35}
        />
      </G>
    );
  } else if (obstacle.shape === "cone") {
    const r = Math.max(3, (dims.radius ?? 0.5) * scale);
    labelOffsetX = r + 8;
    shapeNode = (
      <G>
        <Circle
          r={r}
          fill={fill}
          fillOpacity={0.85}
          stroke="#1f2937"
          strokeWidth={1.2}
        />
        <Circle r={r * 0.45} fill="none" stroke="#ffffff" strokeOpacity={0.5} />
        <Circle r={Math.min(2.2, r * 0.35)} fill="#1f2937" />
      </G>
    );
  } else if (obstacle.shape === "sphere") {
    const r = Math.max(3, (dims.radius ?? 0.5) * scale);
    labelOffsetX = r + 8;
    shapeNode = (
      <G>
        <Circle
          r={r}
          fill={fill}
          fillOpacity={0.88}
          stroke="#1f2937"
          strokeWidth={1.2}
        />
        <Circle
          cx={-r * 0.3}
          cy={-r * 0.3}
          r={r * 0.28}
          fill="#ffffff"
          fillOpacity={0.45}
        />
      </G>
    );
  } else if (obstacle.shape === "capsule") {
    const r = Math.max(2.5, (dims.radius ?? 0.2) * scale);
    labelOffsetX = r + 8;
    shapeNode = (
      <G>
        <Circle
          r={r}
          fill={fill}
          fillOpacity={0.9}
          stroke="#1f2937"
          strokeWidth={1.2}
        />
        <Circle r={r * 0.45} fill="#ffffff" fillOpacity={0.35} />
      </G>
    );
  } else {
    // cylinder
    const r = Math.max(3, (dims.radius ?? 0.5) * scale);
    labelOffsetX = r + 8;
    shapeNode = (
      <G>
        <Circle
          r={r}
          fill={fill}
          fillOpacity={0.85}
          stroke="#1f2937"
          strokeWidth={1.2}
        />
        {r > 4.5 && (
          <Circle
            r={Math.max(2, r - 3.5)}
            fill="none"
            stroke="#ffffff"
            strokeOpacity={0.45}
            strokeWidth={1.2}
          />
        )}
      </G>
    );
  }

  return (
    <G key={obstacle.id} transform={`translate(${svgPos.x},${svgPos.y})`}>
      {obstacle.live && scale >= 6 && (
        <Circle
          r={Math.max(6, (dims.radius ?? (dims.size_x ?? 1) / 2) * scale) + 3.5}
          fill="none"
          stroke={fill}
          strokeOpacity={0.28}
          strokeWidth={1.2}
          strokeDasharray="3 3"
        />
      )}
      {shapeNode}
      {showLabels && (
        <SvgText
          x={labelOffsetX}
          y={3}
          textAnchor="start"
          fontSize="9.5"
          fontWeight="600"
          fill="#334155"
        >
          {obstacle.name}
        </SvgText>
      )}
    </G>
  );
}

export function WarehouseMap({
  snapshot,
  now,
  live,
  onUpdateStation,
  onResetStations,
  stationBusy = false,
}: {
  snapshot: FleetSnapshot;
  now: number;
  live: boolean;
  onUpdateStation?: (
    stationId: StationId,
    coords: StationCoordinates,
  ) => Promise<boolean>;
  onResetStations?: () => Promise<boolean>;
  stationBusy?: boolean;
}) {
  const [zoom, setZoom] = useState(1);
  const [labels, setLabels] = useState(true);
  const [followCar, setFollowCar] = useState(false);
  const [fullWorld, setFullWorld] = useState(false);
  const [placing, setPlacing] = useState<StationId | null>(null);
  const [editorOpen, setEditorOpen] = useState(false);
  const [mapSize, setMapSize] = useState({ width: LIVE_WIDTH, height: LIVE_HEIGHT });
  const [draftA, setDraftA] = useState<{ x: string; y: string } | null>(null);
  const [draftB, setDraftB] = useState<{ x: string; y: string } | null>(null);
  const [inputError, setInputError] = useState<string | null>(null);

  const task = activeMission(snapshot);
  const robot = snapshot.robot;
  const worldState = live ? snapshot.world : undefined;
  const telemetry = worldState?.telemetry[robot.robot_id];
  const world = robot.worldPose;
  const online = robot.connected && !isStale(robot, now);

  if (!live) {
    const width = DEMO_WIDTH / zoom;
    const height = DEMO_HEIGHT / zoom;
  return (
    <Panel
      title="Live warehouse map"
        subtitle="Warehouse 01 / Ground floor"
        action={<Badge label="DEMO LIVE" tone={online ? "green" : "red"} />}
    >
      <View style={{ backgroundColor: "#fafbfc", paddingTop: 14 }}>
        <View
          style={[
            s.row,
            { paddingHorizontal: 20, justifyContent: "space-between" },
          ]}
        >
          <Text style={s.label}>WAREHOUSE 01</Text>
          <Text style={[s.caption, { fontSize: 10 }]}>
              Application map units
          </Text>
        </View>
          <View
            style={{
              width: "100%",
              aspectRatio: DEMO_WIDTH / DEMO_HEIGHT,
              minHeight: 180,
            }}
          >
          <Svg
            width="100%"
            height="100%"
              viewBox={`${(DEMO_WIDTH - width) / 2} ${(DEMO_HEIGHT - height) / 2} ${width} ${height}`}
              accessibilityLabel={`Warehouse map. ${robot.name} at x ${Math.round(robot.pose.x)}, y ${Math.round(robot.pose.y)}. ${task ? `Heading to ${STATIONS[task.destination].label}.` : "No active mission."}`}
            accessibilityRole="image"
          >
            <Defs>
              <Pattern
                id="grid"
                width="20"
                height="20"
                patternUnits="userSpaceOnUse"
              >
                <Circle cx="1" cy="1" r="0.7" fill="#dce1e5" />
              </Pattern>
            </Defs>
            <Rect width="800" height="390" fill="url(#grid)" />
            <Rect
              x="68"
              y="47"
              width="664"
              height="300"
              rx="6"
              fill="#fcfcfd"
              stroke="#cbd2d9"
              strokeWidth="3"
            />
              <G>
                <Rect
                  x="91"
                  y="187"
                  width="618"
                  height="66"
                  rx="5"
                  fill="#f0f2f4"
                />
                <Path d="M105 220H696" stroke="#d8dfe6" strokeDasharray="5 6" />
                {[0, 1, 2, 3].map((index) => (
                  <G key={index}>
                    {[82, 274].map((y) => (
                      <G key={y}>
                        <Rect
                          x={209 + index * 104}
                          y={y}
                          width="74"
                          height="61"
                          rx="3"
                          fill="#e7ebef"
                          stroke="#cbd3db"
                        />
                        {[1, 2].map((n) => (
                          <Line
                            key={n}
                            x1={209 + index * 104 + n * 24}
                            x2={209 + index * 104 + n * 24}
                            y1={y + 6}
                            y2={y + 55}
                            stroke="#cbd3db"
                          />
                        ))}
                        <Line
                          x1={215 + index * 104}
                          x2={277 + index * 104}
                          y1={y + 30}
                          y2={y + 30}
                          stroke="#cbd3db"
                        />
                      </G>
                    ))}
                    {labels && (
                      <SvgText
                        x={246 + index * 104}
                        y="163"
                        textAnchor="middle"
                        fontSize="10"
                        fill="#85919d"
                      >
                        AISLE 0{index + 1}
                      </SvgText>
                    )}
                  </G>
                ))}
                {labels && (
                  <SvgText
                    x="400"
                    y="69"
                    textAnchor="middle"
                    fontSize="10"
                    fill="#85919d"
                    letterSpacing="2"
                  >
                    STORAGE ZONE
                  </SvgText>
                )}
              </G>
              {Object.entries(STATIONS).map(([key, station]) => (
              <G key={key}>
                <Rect
                  x={station.x - 33}
                  y={station.y - 32}
                  width="66"
                  height="64"
                  rx="7"
                  fill={key === "station_a" ? "#e5eee9" : "#fff1e7"}
                  stroke={key === "station_a" ? "#bdd3c6" : "#e9c5a9"}
                  strokeDasharray="4 3"
                />
                <Circle
                  cx={station.x}
                  cy={station.y}
                  r="15"
                  fill={key === "station_a" ? "#d1e3d8" : "#ffdac1"}
                />
                <SvgText
                  x={station.x}
                  y={station.y + 5}
                  textAnchor="middle"
                  fontWeight="700"
                  fontSize="13"
                  fill={key === "station_a" ? "#448364" : "#bc5b27"}
                >
                  {key === "station_a" ? "A" : "B"}
                </SvgText>
                {labels && (
                  <G>
                    <SvgText
                      x={station.x}
                      y={station.y + 50}
                      textAnchor="middle"
                      fontSize="12"
                      fontWeight="600"
                      fill={colors.ink}
                    >
                      {station.label}
                    </SvgText>
                    <SvgText
                      x={station.x}
                      y={station.y + 65}
                      textAnchor="middle"
                      fontSize="9"
                      fill="#85919d"
                    >
                        {station.description}
                    </SvgText>
                  </G>
                )}
              </G>
            ))}
              {task && (
              <Path
                d={`M${task.origin.x} ${task.origin.y} L${STATIONS[task.destination].x} ${STATIONS[task.destination].y}`}
                stroke="#ed8751"
                strokeWidth="3"
                strokeDasharray="7 6"
                fill="none"
              />
            )}
            {snapshot.scenario === "obstacle" && (
              <G>
                <Rect
                  x="389"
                  y="202"
                  width="22"
                  height="36"
                  rx="3"
                  fill="#e7b375"
                  stroke="#bb884b"
                />
                <Path d="M393 208l14 22m-14 0l14-22" stroke="#bb884b" />
              </G>
            )}
              <G transform={`translate(${robot.pose.x},${robot.pose.y})`}>
                <Circle
                  r="35"
                  fill={online ? colors.orange : "#8d98a6"}
                  opacity="0.1"
                />
                <Circle
                  r="25"
                  fill="none"
                  stroke={online ? colors.orange : "#8d98a6"}
                  strokeOpacity="0.25"
                />
                <G transform={`rotate(${(robot.pose.yaw * 180) / Math.PI})`}>
                  <Rect
                    x="-17"
                    y="-14"
                    width="34"
                    height="28"
                    rx="7"
                    fill={online ? colors.orange : "#8d98a6"}
                    stroke="white"
                    strokeWidth="2"
                  />
                  <Path
                    d="M-3 -5L5 0L-3 5"
                    stroke="white"
                    strokeWidth="2"
                    fill="none"
                  />
                </G>
                {labels && (
                  <SvgText
                    x="0"
                    y="-41"
                    textAnchor="middle"
                    fill={colors.ink}
                    fontWeight="700"
                    fontSize="11"
                  >
                    {robot.name}
                  </SvgText>
                )}
              </G>
          </Svg>
        </View>
          <View
            style={[s.row, { padding: 16, justifyContent: "space-between" }]}
          >
          <View style={s.row}>
            <Badge label="A Receiving" tone="green" />
            <Badge label="B Dispatch" tone="orange" />
          </View>
          <View style={s.row}>
            <Button
              label="Zoom out"
              icon={Minus}
              onPress={() => setZoom((z) => Math.max(1, z - 0.25))}
              disabled={zoom <= 1}
            />
            <Button
              label="Zoom in"
              icon={Plus}
              onPress={() => setZoom((z) => Math.min(2, z + 0.25))}
              disabled={zoom >= 2}
            />
            <Button
              label="Center"
              icon={Crosshair}
              onPress={() => setZoom(1)}
            />
            <Button
              label="Labels"
              icon={Layers}
              onPress={() => setLabels(!labels)}
              selected={labels}
            />
          </View>
        </View>
      </View>
      <View
        style={[
          s.row,
          {
            padding: 16,
            borderTopWidth: 1,
            borderTopColor: colors.border,
            justifyContent: "space-between",
          },
        ]}
      >
        <Text style={s.caption}>
            Position {Math.round(robot.pose.x)}, {Math.round(robot.pose.y)} /
            yaw {robot.pose.yaw.toFixed(2)}
          </Text>
          <Text
            style={[s.caption, { color: online ? colors.green : colors.red }]}
          >
            {online ? "Fresh telemetry" : "Offline / stale"}
          </Text>
        </View>
      </Panel>
    );
  }

  // LIVE SIMULATOR WORLD VIEW
  const activeBounds = worldState?.bounds ?? DEFAULT_LIVE_BOUNDS;
  const groundPlane = worldState?.ground_plane ?? DEFAULT_GROUND_PLANE;
  const bounds = fullWorld
    ? {
        min_x: Math.min(groundPlane.min_x, activeBounds.min_x),
        max_x: Math.max(groundPlane.max_x, activeBounds.max_x),
        min_y: Math.min(groundPlane.min_y, activeBounds.min_y),
        max_y: Math.max(groundPlane.max_y, activeBounds.max_y),
      }
    : activeBounds;
  const projector = createWorldProjector(bounds, LIVE_WIDTH, LIVE_HEIGHT, 56, 44);
  const { scale, toSvg, fromSvg } = projector;
  const groundWidthM = Math.round(groundPlane.max_x - groundPlane.min_x);
  const groundHeightM = Math.round(groundPlane.max_y - groundPlane.min_y);

  const stationA = worldState?.stations.station_a ?? {
    id: "station_a",
    label: "Station A",
    ...WORLD_STATIONS.station_a,
  };
  const stationB = worldState?.stations.station_b ?? {
    id: "station_b",
    label: "Station B",
    ...WORLD_STATIONS.station_b,
  };
  const stationsList = worldState
    ? Object.values(worldState.stations)
    : [stationA, stationB];

  const initialPose = telemetry?.initial_pose ?? worldState?.initial_pose;
  const initialSvg = initialPose
    ? toSvg(initialPose.x, initialPose.y)
    : undefined;

  const vehicle = worldState?.vehicle ?? {
    robot_id: robot.robot_id,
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
  };

  const obstacles = worldState?.obstacles ?? [];
  const carSvg = world
    ? toSvg(world.x, world.y)
    : toSvg(stationA.x, stationA.y);

  const effectiveZoom = followCar ? Math.max(1.5, zoom) : zoom;
  const viewW = LIVE_WIDTH / effectiveZoom;
  const viewH = LIVE_HEIGHT / effectiveZoom;
  const viewX =
    followCar && world
      ? Math.max(0, Math.min(LIVE_WIDTH - viewW, carSvg.x - viewW / 2))
      : (LIVE_WIDTH - viewW) / 2;
  const viewY =
    followCar && world
      ? Math.max(0, Math.min(LIVE_HEIGHT - viewH, carSvg.y - viewH / 2))
      : (LIVE_HEIGHT - viewH) / 2;

  const originSvg = toSvg(0, 0);
  const gridStep = chooseGridStep(
    Math.max(bounds.max_x - bounds.min_x, bounds.max_y - bounds.min_y),
  );
  const scaleBarMeters = chooseScaleBarMeters(scale);
  const minXTick = Math.ceil(bounds.min_x / gridStep) * gridStep;
  const maxXTick = Math.floor(bounds.max_x / gridStep) * gridStep;
  const minYTick = Math.ceil(bounds.min_y / gridStep) * gridStep;
  const maxYTick = Math.floor(bounds.max_y / gridStep) * gridStep;
  const xTicks: number[] = [];
  for (let x = minXTick; x <= maxXTick; x += gridStep) xTicks.push(x);
  const yTicks: number[] = [];
  for (let y = minYTick; y <= maxYTick; y += gridStep) yTicks.push(y);

  const frameTopLeft = toSvg(bounds.min_x, bounds.max_y);
  const frameWidthPx = (bounds.max_x - bounds.min_x) * scale;
  const frameHeightPx = (bounds.max_y - bounds.min_y) * scale;
  const groundTopLeft = toSvg(groundPlane.min_x, groundPlane.max_y);
  const groundWidthPx = (groundPlane.max_x - groundPlane.min_x) * scale;
  const groundHeightPx = (groundPlane.max_y - groundPlane.min_y) * scale;
  const activeTopLeft = toSvg(activeBounds.min_x, activeBounds.max_y);
  const activeWidthPx = (activeBounds.max_x - activeBounds.min_x) * scale;
  const activeHeightPx = (activeBounds.max_y - activeBounds.min_y) * scale;

  const trailPoints = (telemetry?.trail ?? [])
    .map((pt) => {
      const p = toSvg(pt.x, pt.y);
      return `${p.x.toFixed(1)},${p.y.toFixed(1)}`;
    })
    .join(" ");

  const activeGoalStation = task
    ? stationsList.find((st) => st.id === task.destination)
    : undefined;
  const activeGoalSvg = activeGoalStation
    ? toSvg(activeGoalStation.x, activeGoalStation.y)
    : undefined;

  const carLenPx = vehicle.length_m * scale;
  const carWidPx = vehicle.width_m * scale;
  const bodyOffsetPx = vehicle.body_offset_x_m * scale;
  const rearAxleX = -0.9756 * scale;
  const frontAxleX = rearAxleX + vehicle.wheelbase_m * scale;
  const halfTrackY = (vehicle.wheel_separation_m / 2) * scale;
  const wheelLenPx = Math.max(3, 0.64 * scale);
  const wheelWidPx = Math.max(1.8, 0.28 * scale);
  const steerDeg = -((telemetry?.steering_rad ?? 0) * 180) / Math.PI;
  const carRotDeg = world ? (-world.theta * 180) / Math.PI : 0;
  const isReversing = Boolean(telemetry?.reverse);
  const isMoving = (telemetry?.speed_mps ?? 0) > 0.02;

  const modeLabel = !online
    ? "OFFLINE"
    : telemetry?.control_mode === "manual"
      ? isReversing
        ? "MANUAL REV"
        : "MANUAL FWD"
      : telemetry?.control_mode === "autonomous"
        ? telemetry.maneuvering
          ? "3-PT TURN"
          : isReversing
            ? "AUTO REV"
            : "AUTO FWD"
        : "IDLE";

  const outside =
    world &&
    (world.x < bounds.min_x ||
      world.x > bounds.max_x ||
      world.y < bounds.min_y ||
      world.y > bounds.max_y);

  const liveObstacleCount = obstacles.filter((o) => o.live).length;
  const adapterLabel = worldState
    ? worldState.adapter === "gazebo"
      ? "GAZEBO LIVE"
      : "MOCK LIVE"
    : "LIVE API";

  const canEditStations = Boolean(onUpdateStation);
  const stationALocked = stationBusy || task?.destination === "station_a";
  const stationBLocked = stationBusy || task?.destination === "station_b";

  const currentDraftA = draftA ?? {
    x: stationA.x.toFixed(2),
    y: stationA.y.toFixed(2),
  };
  const currentDraftB = draftB ?? {
    x: stationB.x.toFixed(2),
    y: stationB.y.toFixed(2),
  };

  const handleMapLayout = (event: LayoutChangeEvent) => {
    const { width, height } = event.nativeEvent.layout;
    if (width > 0 && height > 0) setMapSize({ width, height });
  };

  const handleMapPress = (event: GestureResponderEvent) => {
    if (!placing || !onUpdateStation) return;
    let relX = event.nativeEvent.locationX;
    let relY = event.nativeEvent.locationY;
    let boxW = mapSize.width;
    let boxH = mapSize.height;

    if (Platform.OS === "web") {
      const target = event.currentTarget as unknown as {
        getBoundingClientRect?: () => {
          left: number;
          top: number;
          width: number;
          height: number;
        };
      };
      const nativeMouse = event.nativeEvent as unknown as {
        clientX?: number;
        clientY?: number;
      };
      if (
        typeof target?.getBoundingClientRect === "function" &&
        typeof nativeMouse.clientX === "number" &&
        typeof nativeMouse.clientY === "number"
      ) {
        const rect = target.getBoundingClientRect();
        relX = nativeMouse.clientX - rect.left;
        relY = nativeMouse.clientY - rect.top;
        boxW = rect.width;
        boxH = rect.height;
      }
    }

    if (boxW <= 0 || boxH <= 0) return;
    const svgX = viewX + (relX / boxW) * viewW;
    const svgY = viewY + (relY / boxH) * viewH;
    const worldPt = fromSvg(svgX, svgY);
    const roundedX = Math.round(worldPt.x * 100) / 100;
    const roundedY = Math.round(worldPt.y * 100) / 100;
    const targetStation = placing;
    setPlacing(null);
    setInputError(null);
    if (targetStation === "station_a") setDraftA(null);
    else setDraftB(null);
    void onUpdateStation(targetStation, { x: roundedX, y: roundedY, theta: 0 });
  };

  const saveDraftStation = (stationId: StationId) => {
    if (!onUpdateStation) return;
    const draft = stationId === "station_a" ? currentDraftA : currentDraftB;
    const x = Number(draft.x.trim());
    const y = Number(draft.y.trim());
    if (!Number.isFinite(x) || !Number.isFinite(y)) {
      setInputError("Enter valid numeric metre coordinates for X and Y.");
      return;
    }
    setInputError(null);
    if (stationId === "station_a") setDraftA(null);
    else setDraftB(null);
    void onUpdateStation(stationId, {
      x: Math.round(x * 100) / 100,
      y: Math.round(y * 100) / 100,
      theta: 0,
    });
  };

  const snapStationTo = (
    stationId: StationId,
    pose: { x: number; y: number; theta?: number },
  ) => {
    if (!onUpdateStation) return;
    setInputError(null);
    if (stationId === "station_a") setDraftA(null);
    else setDraftB(null);
    void onUpdateStation(stationId, {
      x: Math.round(pose.x * 100) / 100,
      y: Math.round(pose.y * 100) / 100,
      theta: pose.theta ?? 0,
    });
  };

  void WORLD_BOUNDS;
  void worldToMap;

  return (
    <Panel
      title="Live simulator environment"
      subtitle={
        worldState
          ? `World "${worldState.world}" / ${vehicle.model} / ${worldState.adapter === "gazebo" ? "Gazebo Harmonic Transport" : "Mock kinematic adapter"}`
          : "Gazebo world frame / metres & radians"
      }
      action={
        <View style={s.row}>
          <Badge
            label={modeLabel}
            tone={isMoving ? "orange" : online ? "green" : "red"}
          />
          <Badge label={adapterLabel} tone={online ? "green" : "red"} />
        </View>
      }
    >
      <View style={{ backgroundColor: "#f8fafc", paddingTop: 12 }}>
        <View
          style={[
            s.row,
            {
              paddingHorizontal: 20,
              justifyContent: "space-between",
              marginBottom: 6,
            },
          ]}
        >
          <Text style={s.label}>
            WORLD: {(worldState?.world ?? "shapes").toUpperCase()} ({vehicle.model})
          </Text>
          <Text style={[s.caption, { fontSize: 10 }]}>
            {groundWidthM}×{groundHeightM} m floor · 1:1 metric (+X East, +Y
            North) · {obstacles.length} shapes
            {liveObstacleCount > 0 ? ` (${liveObstacleCount} live)` : ""}
          </Text>
        </View>

        {placing && (
          <View
            style={[
              s.row,
              {
                marginHorizontal: 16,
                marginBottom: 8,
                paddingHorizontal: 14,
                paddingVertical: 10,
                borderRadius: 12,
                backgroundColor:
                  placing === "station_a" ? "#dcfce7" : "#ffedd5",
                borderWidth: 1.5,
                borderColor: placing === "station_a" ? "#15803d" : "#c2410c",
                justifyContent: "space-between",
              },
            ]}
          >
            <Text
              style={[
                s.text,
                {
                  fontWeight: "700",
                  color: placing === "station_a" ? "#166534" : "#9a3412",
                },
              ]}
            >
              Click anywhere on the map to place{" "}
              {placing === "station_a" ? "Station A" : "Station B"}
            </Text>
            <Button label="Cancel" onPress={() => setPlacing(null)} />
          </View>
        )}

        <View
          onLayout={handleMapLayout}
          style={{
            width: "100%",
            aspectRatio: LIVE_WIDTH / LIVE_HEIGHT,
            minHeight: 220,
            position: "relative",
          }}
        >
          <Svg
            width="100%"
            height="100%"
            viewBox={`${viewX} ${viewY} ${viewW} ${viewH}`}
            accessibilityLabel={
              !world
                ? "Warehouse map. Robot pose unavailable. Waiting for backend telemetry."
                : `Warehouse map. ${robot.name} at x ${world.x.toFixed(2)}, y ${world.y.toFixed(2)} metres. ${task ? `Heading to ${STATIONS[task.destination].label}.` : "No active mission."}`
            }
            accessibilityRole="image"
          >
            {/* World ground backdrop */}
            <Defs>
              <ClipPath id="live-world-clip">
                <Rect
                  x={frameTopLeft.x}
                  y={frameTopLeft.y}
                  width={frameWidthPx}
                  height={frameHeightPx}
                  rx={6}
                />
              </ClipPath>
            </Defs>
            <Rect width={LIVE_WIDTH} height={LIVE_HEIGHT} fill="#f1f5f9" />
            <Rect
              x={frameTopLeft.x}
              y={frameTopLeft.y}
              width={frameWidthPx}
              height={frameHeightPx}
              rx={6}
              fill="#e2e8f0"
            />
            {/* True Gazebo ground_plane floor clipped to viewport */}
            <G clipPath="url(#live-world-clip)">
              <Rect
                x={groundTopLeft.x}
                y={groundTopLeft.y}
                width={groundWidthPx}
                height={groundHeightPx}
                fill="#f8fafc"
                stroke="#94a3b8"
                strokeWidth={1.5}
              />
              {fullWorld && (
                <Rect
                  x={activeTopLeft.x}
                  y={activeTopLeft.y}
                  width={activeWidthPx}
                  height={activeHeightPx}
                  fill="#eef2ff"
                  fillOpacity={0.35}
                  stroke="#6366f1"
                  strokeOpacity={0.45}
                  strokeWidth={1.2}
                  strokeDasharray="4 4"
                />
              )}
            </G>
            <Rect
              x={frameTopLeft.x}
              y={frameTopLeft.y}
              width={frameWidthPx}
              height={frameHeightPx}
              rx={6}
              fill="none"
              stroke={
                placing
                  ? placing === "station_a"
                    ? "#15803d"
                    : "#c2410c"
                  : "#cbd5e1"
              }
              strokeWidth={placing ? 2.5 : 2}
            />

            {/* 2m metric grid lines & ruler ticks */}
            {xTicks.map((x) => {
              const pTop = toSvg(x, bounds.max_y);
              const pBot = toSvg(x, bounds.min_y);
              const isAxis = x === 0;
              return (
                <G key={`gx-${x}`}>
                  <Line
                    x1={pTop.x}
                    y1={pTop.y}
                    x2={pBot.x}
                    y2={pBot.y}
                    stroke={isAxis ? "#94a3b8" : "#e2e8f0"}
                    strokeWidth={isAxis ? 1.4 : 1}
                    strokeDasharray={isAxis ? "4 3" : undefined}
                  />
                  <SvgText
                    x={pBot.x}
                    y={pBot.y + 15}
                    textAnchor="middle"
                    fontSize="9"
                    fill="#64748b"
                  >
                    {x}m
                  </SvgText>
                </G>
              );
            })}
            {yTicks.map((y) => {
              const pLeft = toSvg(bounds.min_x, y);
              const pRight = toSvg(bounds.max_x, y);
              const isAxis = y === 0;
              return (
                <G key={`gy-${y}`}>
                  <Line
                    x1={pLeft.x}
                    y1={pLeft.y}
                    x2={pRight.x}
                    y2={pRight.y}
                    stroke={isAxis ? "#94a3b8" : "#e2e8f0"}
                    strokeWidth={isAxis ? 1.4 : 1}
                    strokeDasharray={isAxis ? "4 3" : undefined}
                  />
                  <SvgText
                    x={pLeft.x - 8}
                    y={pLeft.y + 3}
                    textAnchor="end"
                    fontSize="9"
                    fill="#64748b"
                  >
                    {y}m
                  </SvgText>
                </G>
              );
            })}

            {/* World origin marker (0, 0) */}
            <G transform={`translate(${originSvg.x},${originSvg.y})`}>
              <Line
                x1={-6}
                y1={0}
                x2={6}
                y2={0}
                stroke="#64748b"
                strokeWidth={1.5}
              />
              <Line
                x1={0}
                y1={-6}
                x2={0}
                y2={6}
                stroke="#64748b"
                strokeWidth={1.5}
              />
            </G>

            {/* Simulator Initial Position Marker */}
            {initialPose && initialSvg && (
              <G transform={`translate(${initialSvg.x},${initialSvg.y})`}>
                <Circle
                  r={11}
                  fill="#ede9fe"
                  fillOpacity={0.85}
                  stroke="#6d28d9"
                  strokeWidth={1.5}
                  strokeDasharray="3 2"
                />
                <Polygon
                  points="0,-6 6,0 0,6 -6,0"
                  fill="#7c3aed"
                  stroke="#ffffff"
                  strokeWidth={1}
                />
                {labels && (
                  <G transform="translate(-54, 18)">
                    <Rect
                      x={-36}
                      y={-10}
                      width={72}
                      height={15}
                      rx={7}
                      fill="#f5f3ff"
                      stroke="#c4b5fd"
                      strokeWidth={1}
                    />
                    <SvgText
                      x={0}
                      y={0.5}
                      textAnchor="middle"
                      fontSize="8.5"
                      fontWeight="800"
                      fill="#5b21b6"
                    >
                      INIT ({initialPose.x.toFixed(1)}, {initialPose.y.toFixed(1)})
                    </SvgText>
                  </G>
                )}
              </G>
            )}

            {/* User-configurable Stations with goal tolerance zones */}
            {stationsList.map((st) => {
              const p = toSvg(st.x, st.y);
              const isA = st.id === "station_a";
              const isTarget = task?.destination === st.id;
              const tolRadius = vehicle.goal_tolerance_m * scale;
              const accent = isA ? "#15803d" : "#c2410c";
              const softFill = isA ? "#dcfce7" : "#ffedd5";
              const badge = isA
                ? "A"
                : st.id === "station_b"
                  ? "B"
                  : st.id.slice(-1).toUpperCase();
              return (
                <G key={st.id} transform={`translate(${p.x},${p.y})`}>
                  <Circle
                    r={tolRadius}
                    fill={softFill}
                    fillOpacity={isTarget ? 0.65 : 0.35}
                    stroke={accent}
                    strokeOpacity={isTarget ? 0.9 : 0.45}
                    strokeWidth={isTarget ? 2.2 : 1.3}
                    strokeDasharray="5 4"
                  />
                  <Circle
                    r={13}
                    fill={softFill}
                    stroke={accent}
                    strokeWidth={1.5}
                  />
                  <SvgText
                    x={0}
                    y={4.5}
                    textAnchor="middle"
                    fontWeight="800"
                    fontSize="12"
                    fill={accent}
                  >
                    {badge}
                  </SvgText>
                  {labels && (
                    <G>
                      <SvgText
                        x={0}
                        y={tolRadius + 14}
                        textAnchor="middle"
                        fontSize="11"
                        fontWeight="700"
                        fill={colors.ink}
                      >
                        {st.label}
                      </SvgText>
                      <SvgText
                        x={0}
                        y={tolRadius + 26}
                        textAnchor="middle"
                        fontSize="9"
                        fill="#64748b"
                      >
                        ({st.x.toFixed(2)}, {st.y.toFixed(2)} m)
                      </SvgText>
                    </G>
                  )}
                </G>
              );
            })}

            {/* Live Gazebo obstacle shapes */}
            {obstacles.map((obs) =>
              renderObstacle(
                obs,
                scale,
                toSvg(obs.pose.x, obs.pose.y),
                labels && !fullWorld,
              ),
            )}

            {/* Live trajectory trail */}
            {trailPoints.length > 0 && (
              <Polyline
                points={trailPoints}
                fill="none"
                stroke="#f97316"
                strokeWidth={2.5}
                strokeOpacity={0.7}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            )}

            {/* Active mission goal vector */}
            {world && activeGoalSvg && (
              <Line
                x1={carSvg.x}
                y1={carSvg.y}
                x2={activeGoalSvg.x}
                y2={activeGoalSvg.y}
                stroke="#ea580c"
                strokeWidth={2}
                strokeDasharray="6 5"
                strokeOpacity={0.75}
              />
            )}

            {/* True-to-scale blue hatchback car */}
            {world && (
              <G transform={`translate(${carSvg.x},${carSvg.y})`}>
                <G transform={`rotate(${carRotDeg})`}>
                  <Ellipse
                    cx={bodyOffsetPx}
                    cy={0}
                    rx={carLenPx * 0.62}
                    ry={carWidPx * 0.72}
                    fill={online ? "#2563eb" : "#64748b"}
                    fillOpacity={0.12}
                  />
                  {[-halfTrackY, halfTrackY].map((wy, idx) => (
                    <Rect
                      key={`rw-${idx}`}
                      x={rearAxleX - wheelLenPx / 2}
                      y={wy - wheelWidPx / 2}
                      width={wheelLenPx}
                      height={wheelWidPx}
                      rx={2}
                      fill="#1e293b"
                    />
                  ))}
                  {[-halfTrackY, halfTrackY].map((wy, idx) => (
                    <G
                      key={`fw-${idx}`}
                      transform={`translate(${frontAxleX},${wy}) rotate(${steerDeg})`}
                    >
                      <Rect
                        x={-wheelLenPx / 2}
                        y={-wheelWidPx / 2}
                        width={wheelLenPx}
                        height={wheelWidPx}
                        rx={2}
                        fill="#0f172a"
                        stroke="#94a3b8"
                        strokeWidth={0.6}
                      />
                    </G>
                  ))}
                  <Rect
                    x={bodyOffsetPx - carLenPx / 2}
                    y={-carWidPx / 2}
                    width={carLenPx}
                    height={carWidPx}
                    rx={Math.min(carWidPx * 0.35, Math.max(2, carWidPx * 0.24))}
                    fill={online ? "#2563eb" : "#64748b"}
                    stroke={online ? "#1e3a8a" : "#334155"}
                    strokeWidth={scale >= 6 ? 2 : 1.2}
                  />
                  <Path
                    d={`M ${bodyOffsetPx + carLenPx * 0.08} ${-carWidPx * 0.34} L ${bodyOffsetPx + carLenPx * 0.24} ${-carWidPx * 0.28} L ${bodyOffsetPx + carLenPx * 0.24} ${carWidPx * 0.28} L ${bodyOffsetPx + carLenPx * 0.08} ${carWidPx * 0.34} Z`}
                    fill="#bae6fd"
                    fillOpacity={0.92}
                  />
                  <Rect
                    x={bodyOffsetPx - carLenPx * 0.26}
                    y={-carWidPx * 0.32}
                    width={carLenPx * 0.34}
                    height={carWidPx * 0.64}
                    rx={4}
                    fill={online ? "#60a5fa" : "#94a3b8"}
                  />
                  <Rect
                    x={bodyOffsetPx - carLenPx * 0.38}
                    y={-carWidPx * 0.28}
                    width={carLenPx * 0.1}
                    height={carWidPx * 0.56}
                    rx={2}
                    fill="#93c5fd"
                    fillOpacity={0.8}
                  />
                  <Rect
                    x={bodyOffsetPx + carLenPx / 2 - 4}
                    y={-carWidPx * 0.36}
                    width={4}
                    height={carWidPx * 0.18}
                    rx={1}
                    fill="#fef08a"
                  />
                  <Rect
                    x={bodyOffsetPx + carLenPx / 2 - 4}
                    y={carWidPx * 0.18}
                    width={4}
                    height={carWidPx * 0.18}
                    rx={1}
                    fill="#fef08a"
                  />
                  <Rect
                    x={bodyOffsetPx - carLenPx / 2}
                    y={-carWidPx * 0.36}
                    width={3.5}
                    height={carWidPx * 0.18}
                    rx={1}
                    fill={isReversing ? "#ffffff" : "#ef4444"}
                  />
                  <Rect
                    x={bodyOffsetPx - carLenPx / 2}
                    y={carWidPx * 0.18}
                    width={3.5}
                    height={carWidPx * 0.18}
                    rx={1}
                    fill={isReversing ? "#ffffff" : "#ef4444"}
                  />
                  <Path
                    d={`M ${bodyOffsetPx + carLenPx / 2 + 4} 0 L ${bodyOffsetPx + carLenPx / 2 + 16} 0 M ${bodyOffsetPx + carLenPx / 2 + 11} -4 L ${bodyOffsetPx + carLenPx / 2 + 16} 0 L ${bodyOffsetPx + carLenPx / 2 + 11} 4`}
                    stroke={online ? "#1d4ed8" : "#64748b"}
                    strokeWidth={2}
                    fill="none"
                  />
                  <Circle
                    r={2.5}
                    fill="#ffffff"
                    stroke="#1e3a8a"
                    strokeWidth={1}
                  />
                </G>

                {labels && (
                  <G transform={`translate(0, ${-carWidPx / 2 - 18})`}>
                    <Rect
                      x={-68}
                      y={-12}
                      width={136}
                      height={16}
                      rx={8}
                      fill="#ffffff"
                      fillOpacity={0.9}
                      stroke="#cbd5e1"
                      strokeWidth={1}
                    />
                    <SvgText
                      x={0}
                      y={-0.5}
                      textAnchor="middle"
                      fill={colors.ink}
                      fontWeight="800"
                      fontSize="9.5"
                    >
                      {robot.name} ({vehicle.model})
                    </SvgText>
                  </G>
                )}
              </G>
            )}

            {/* Compass (+Y North) & 2 m scale bar */}
            <G transform={`translate(${LIVE_WIDTH - 46}, 26)`}>
              <Circle
                r={16}
                fill="#ffffff"
                fillOpacity={0.9}
                stroke="#cbd5e1"
              />
              <Path d="M0 -10 L4 2 L0 -1 L-4 2 Z" fill="#ea580c" />
              <SvgText
                x={0}
                y={12}
                textAnchor="middle"
                fontSize="8.5"
                fontWeight="800"
                fill="#334155"
              >
                +Y
              </SvgText>
            </G>
            <G transform={`translate(24, ${LIVE_HEIGHT - 14})`}>
              <Line
                x1={0}
                y1={0}
                x2={scaleBarMeters * scale}
                y2={0}
                stroke="#334155"
                strokeWidth={2}
              />
              <Line
                x1={0}
                y1={-4}
                x2={0}
                y2={4}
                stroke="#334155"
                strokeWidth={1.5}
              />
              <Line
                x1={scaleBarMeters * scale}
                y1={-4}
                x2={scaleBarMeters * scale}
                y2={4}
                stroke="#334155"
                strokeWidth={1.5}
              />
              <SvgText
                x={(scaleBarMeters * scale) / 2}
                y={-5}
                textAnchor="middle"
                fontSize="9"
                fontWeight="700"
                fill="#334155"
              >
                {scaleBarMeters.toFixed(1)} m
              </SvgText>
            </G>
          </Svg>

          {/* Click-to-place interactive overlay */}
          {placing && (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Click map to place ${placing === "station_a" ? "Station A" : "Station B"}`}
              onPress={handleMapPress}
              style={[
                StyleSheet.absoluteFill,
                Platform.OS === "web"
                  ? ({ cursor: "crosshair" } as object)
                  : undefined,
              ]}
            />
          )}
        </View>

        {/* Controls, Station Placement & Legend */}
        <View
          style={[
            s.row,
            {
              padding: 14,
              justifyContent: "space-between",
              flexWrap: "wrap",
            },
          ]}
        >
          <View style={[s.row, { flexWrap: "wrap", flexShrink: 1 }]}>
            {canEditStations && (
              <>
                <Button
                  label={placing === "station_a" ? "Placing A..." : "Set A on map"}
                  icon={MapPin}
                  selected={placing === "station_a"}
                  disabled={stationALocked}
                  onPress={() =>
                    setPlacing((cur) =>
                      cur === "station_a" ? null : "station_a",
                    )
                  }
                />
                <Button
                  label={placing === "station_b" ? "Placing B..." : "Set B on map"}
                  icon={MapPin}
                  selected={placing === "station_b"}
                  disabled={stationBLocked}
                  onPress={() =>
                    setPlacing((cur) =>
                      cur === "station_b" ? null : "station_b",
                    )
                  }
                />
                <Button
                  label="Edit coords"
                  icon={SlidersHorizontal}
                  selected={editorOpen}
                  onPress={() => {
                    setEditorOpen((v) => !v);
                    setInputError(null);
                  }}
                />
            </>
          )}
            {initialPose && <Badge label="Init (Simulator)" tone="neutral" />}
          </View>
          <View style={[s.row, { flexWrap: "wrap", flexShrink: 1 }]}>
            <Button
              label={`Full map (${groundWidthM}m)`}
              icon={Maximize2}
              selected={fullWorld}
              onPress={() => {
                setFullWorld((v) => !v);
                setFollowCar(false);
                setZoom(1);
              }}
            />
            <Button
              label="Zoom out"
              icon={Minus}
              onPress={() => setZoom((z) => Math.max(1, z - 0.25))}
              disabled={zoom <= 1}
            />
            <Button
              label="Zoom in"
              icon={Plus}
              onPress={() => setZoom((z) => Math.min(3, z + 0.25))}
              disabled={zoom >= 3}
            />
            <Button
              label="Follow car"
              icon={LocateFixed}
              onPress={() => {
                setFullWorld(false);
                setFollowCar((v) => !v);
              }}
              selected={followCar}
              disabled={!world}
            />
            <Button
              label="Center"
              icon={Crosshair}
              onPress={() => {
                setFollowCar(false);
                setFullWorld(false);
                setZoom(1);
              }}
            />
            <Button
              label="Labels"
              icon={Layers}
              onPress={() => setLabels(!labels)}
              selected={labels}
            />
          </View>
        </View>

        {/* Inline Station Coordinate Editor */}
        {canEditStations && editorOpen && (
          <View
            style={{
              marginHorizontal: 14,
              marginBottom: 14,
              padding: 14,
              borderRadius: 12,
              backgroundColor: "#ffffff",
              borderWidth: 1,
              borderColor: "#cbd5e1",
              gap: 12,
            }}
          >
            <View style={[s.row, { justifyContent: "space-between" }]}>
              <Text style={s.label}>CONFIGURE STATION A & STATION B (METRES)</Text>
              {onResetStations && (
                <Button
                  label="Reset defaults"
                  icon={RotateCcw}
                  disabled={stationBusy || Boolean(task)}
                  onPress={() => {
                    setDraftA(null);
                    setDraftB(null);
                    setInputError(null);
                    void onResetStations();
                  }}
                />
              )}
            </View>
            {inputError && (
              <Text style={[s.caption, { color: colors.red }]}>{inputError}</Text>
            )}
            {(
              [
                {
                  id: "station_a" as const,
                  title: "Station A",
                  draft: currentDraftA,
                  setDraft: setDraftA,
                  locked: stationALocked,
                  tone: "green" as const,
                },
                {
                  id: "station_b" as const,
                  title: "Station B",
                  draft: currentDraftB,
                  setDraft: setDraftB,
                  locked: stationBLocked,
                  tone: "orange" as const,
                },
              ] as const
            ).map(({ id, title, draft, setDraft, locked, tone }) => (
              <View
                key={id}
                style={[
                  s.row,
                  {
                    backgroundColor: "#f8fafc",
                    padding: 10,
                    borderRadius: 10,
                    borderWidth: 1,
                    borderColor: "#e2e8f0",
                    justifyContent: "space-between",
                  },
                ]}
              >
                <Badge label={title} tone={tone} />
                <View style={[s.row, { flex: 1, minWidth: 220 }]}>
                  <Text style={s.caption}>X (m)</Text>
                  <TextInput
                    accessibilityLabel={`${title} X metres`}
                    keyboardType="numbers-and-punctuation"
                    value={draft.x}
                    editable={!locked}
                    onChangeText={(val) => setDraft({ ...draft, x: val })}
                    style={[s.input, { width: 84, paddingVertical: 6 }]}
                  />
                  <Text style={s.caption}>Y (m)</Text>
                  <TextInput
                    accessibilityLabel={`${title} Y metres`}
                    keyboardType="numbers-and-punctuation"
                    value={draft.y}
                    editable={!locked}
                    onChangeText={(val) => setDraft({ ...draft, y: val })}
                    style={[s.input, { width: 84, paddingVertical: 6 }]}
                  />
                </View>
                <View style={s.row}>
                  <Button
                    label={`Save ${id === "station_a" ? "A" : "B"}`}
                    primary
                    disabled={locked}
                    onPress={() => saveDraftStation(id)}
                  />
                  <Button
                    label="Use car"
                    disabled={locked || !world}
                    onPress={() => world && snapStationTo(id, world)}
                  />
                  {initialPose && (
                    <Button
                      label="Use init"
                      disabled={locked}
                      onPress={() => snapStationTo(id, initialPose)}
                    />
                  )}
                </View>
              </View>
            ))}
          </View>
        )}
      </View>

      {/* Rich live simulator telemetry strip */}
      <View
        style={{
          flexDirection: "row",
          flexWrap: "wrap",
          gap: 10,
          padding: 14,
          borderTopWidth: 1,
          borderTopColor: colors.border,
          backgroundColor: "#ffffff",
        }}
      >
        {[
          {
            label: "CAR POSITION",
            value: world
              ? `X ${world.x.toFixed(2)} m · Y ${world.y.toFixed(2)} m`
              : "Waiting for pose",
          },
          {
            label: "INITIAL POSITION (SIM)",
            value: initialPose
              ? `X ${initialPose.x.toFixed(2)} m · Y ${initialPose.y.toFixed(2)} m (${initialPose.source === "simulator_live" ? "live" : "SDF"})`
              : "Waiting for simulator",
          },
          {
            label: "HEADING (θ)",
            value: world
              ? `${formatHeadingDeg(world.theta)} (${world.theta.toFixed(2)} rad)`
              : "—",
          },
          {
            label: "SPEED / GEAR",
            value: telemetry
              ? `${telemetry.linear_x.toFixed(2)} m/s · ${modeLabel}`
              : modeLabel,
          },
          {
            label: "STEERING / YAW",
            value: telemetry
              ? `${((telemetry.steering_rad * 180) / Math.PI).toFixed(1)}° · ${telemetry.angular_z.toFixed(2)} rad/s`
              : "0.0° · 0.00 rad/s",
          },
          {
            label: "GOAL DISTANCE",
            value:
              telemetry?.goal_distance_m != null
                ? `${telemetry.goal_distance_m.toFixed(2)} m → ${telemetry.goal_station}`
                : "No active goal",
          },
          {
            label: "SIMULATOR LINK",
            value: telemetry
              ? `${telemetry.sim_pose_live ? "Pose live" : "No pose"} · ${telemetry.cmd_subscribed ? "Cmd ready" : "No cmd"}`
              : online
                ? "Connected"
                : "Offline / waiting",
          },
        ].map((item) => (
          <View
            key={item.label}
            style={{
              flexGrow: 1,
              flexBasis: "28%",
              minWidth: 155,
              backgroundColor: "#f8fafc",
              borderRadius: 10,
              padding: 10,
              borderWidth: 1,
              borderColor: "#e2e8f0",
              gap: 3,
            }}
          >
            <Text style={[s.label, { fontSize: 9 }]}>{item.label}</Text>
            <Text style={[s.text, { fontWeight: "700", fontSize: 12.5 }]}>
              {item.value}
            </Text>
          </View>
        ))}
      </View>

      <View
        style={[
          s.row,
          {
            paddingHorizontal: 16,
            paddingVertical: 12,
            borderTopWidth: 1,
            borderTopColor: colors.border,
            justifyContent: "space-between",
          },
        ]}
      >
        <Text style={s.caption}>
          {!world
            ? "Position unavailable. Waiting for a valid backend pose."
            : `Position ${world.x.toFixed(2)}, ${world.y.toFixed(2)} m / theta ${world.theta.toFixed(2)} rad · Pose updated: ${new Date(robot.heartbeat_at).toLocaleTimeString()}`}
        </Text>
        <Text
          style={[s.caption, { color: online ? colors.green : colors.red }]}
        >
          {online ? "Live simulator sync" : "Simulator offline / waiting"}
        </Text>
      </View>
      {outside && (
        <Text
          style={[
            s.caption,
            { paddingHorizontal: 16, paddingBottom: 12, color: colors.orange },
          ]}
        >
          Car is outside the current map bounds. Use Follow car or inspect the
          metre coordinates above.
        </Text>
      )}
    </Panel>
  );
}
