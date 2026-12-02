import { useState } from "react";
import { Text, TextInput, View } from "react-native";
import { RefreshCw } from "lucide-react-native";
import type { FleetController } from "../hooks/use-fleet";
import { activeMission } from "../lib/fleet-domain";
import { ROBOT_ID } from "../lib/fleet-service";
import { GuideTarget } from "./guided-tour";
import { Badge, Button, colors, Panel, s } from "./ui";

export function BackendConnection({ fleet }: { fleet: FleetController }) {
  const [url, setUrl] = useState(fleet.apiBase);
  const locked =
    fleet.pending ||
    !fleet.snapshot ||
    Boolean(
      fleet.snapshot &&
      (activeMission(fleet.snapshot) || fleet.snapshot.robot.status === "busy"),
    );
  return (
    <GuideTarget id="connection">
      <Panel
        title="Connect David's backend"
        subtitle="One robot. Two stations. A clear path to the team demo."
      >
        <View style={s.body}>
          <Badge
            label={fleet.isLive ? "LIVE API SELECTED" : "LOCAL DEMO"}
            tone={fleet.isLive ? "green" : "orange"}
          />
          <Text style={s.text}>
            Mode: {fleet.isLive ? "Live API" : "Local simulation"} / Robot:{" "}
            {ROBOT_ID}
          </Text>
          <Text style={s.caption}>
            Start David&apos;s server, then enter its base URL (not the GitHub
            URL or /api/v1). Connecting only loads data; dispatch buttons send
            commands.
          </Text>
          <Text style={s.label}>BACKEND SERVER URL</Text>
          <TextInput
            accessibilityLabel="Backend server URL"
            placeholder="http://localhost:8000"
            placeholderTextColor={colors.muted}
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="url"
            value={url}
            onChangeText={setUrl}
            editable={!locked}
            style={s.input}
          />
          <View style={s.row}>
            <Button
              label="Connect backend"
              primary
              disabled={locked || !url.trim()}
              onPress={() => fleet.connectBackend(url)}
            />
            <Button
              label="Use local demo"
              disabled={locked || !fleet.isLive}
              onPress={() => fleet.connectBackend("")}
            />
            <Button
              label="Refresh telemetry"
              icon={RefreshCw}
              disabled={fleet.pending}
              onPress={() => void fleet.refresh()}
            />
          </View>
          <Text selectable style={s.caption}>
            API base: {fleet.apiBase || "Not configured (demo)"}
          </Text>
          <Text style={s.caption}>
            This URL is session-only. Reopening the app uses
            EXPO_PUBLIC_API_BASE_URL, or the safe local demo. Never enter
            credentials. The deployed HTTPS site needs an HTTPS backend with
            CORS allowing this site&apos;s origin. On a phone, localhost means
            the phone; use your server&apos;s LAN address.
          </Text>
          <Text style={s.caption}>
            Live telemetry streams via Server-Sent Events (/api/v1/events) with
            500ms polling fallback; recent history refreshes every 5 seconds.
            Failed reads back off to 30 seconds (Retry-After up to 60).
          </Text>
          {fleet.snapshot?.world ? (
            <View
              style={{
                backgroundColor: "#f0fdf4",
                padding: 12,
                borderRadius: 10,
                borderWidth: 1,
                borderColor: "#bbf7d0",
                gap: 4,
              }}
            >
              <Text style={[s.label, { color: colors.green }]}>
                LIVE SIMULATOR WORLD SYNCED (/api/v1/world)
              </Text>
              <Text style={s.caption}>
                Adapter: {fleet.snapshot.world.adapter} · World:{" "}
                {fleet.snapshot.world.world} · Model:{" "}
                {fleet.snapshot.world.vehicle.model} ·{" "}
                {fleet.snapshot.world.obstacles.length} obstacles
              </Text>
              <Text style={s.caption}>
                Stations:{" "}
                {Object.values(fleet.snapshot.world.stations)
                  .map(
                    (st) => `${st.label} (${st.x.toFixed(1)}, ${st.y.toFixed(1)} m)`,
                  )
                  .join(" · ")}
              </Text>
            </View>
          ) : (
            <Text style={[s.caption, { color: colors.orange }]}>
              Connect to the backend (e.g. http://localhost:8000) to load live
              simulator stations, obstacle geometry, and telemetry from
              /api/v1/world.
            </Text>
          )}
        </View>
      </Panel>
    </GuideTarget>
  );
}
