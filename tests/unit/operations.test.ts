import { describe, expect, it } from "vitest";
import {
  throughputMetrics,
  manualDriveError,
  ROBOT_CAPABILITY_ROADMAP,
} from "../../src/lib/operations";
import { createDemo } from "../../src/lib/demo-simulator";
import { adaptTask } from "../../src/lib/backend-contract";
import { backendTask } from "./backend-fixtures";

describe("Observed operations metrics", () => {
  const now = Date.parse("2026-12-07T12:00:00Z");
  const task = (seconds: number, finished = now) =>
    adaptTask(
      backendTask({
        state: "completed",
        created_at: new Date(finished - seconds * 1000 - 2000).toISOString(),
        started_at: new Date(finished - seconds * 1000).toISOString(),
        finished_at: new Date(finished).toISOString(),
      }),
    );
  it("counts only completions in the last hour without projecting capacity", () => {
    const result = throughputMetrics(
      [
        task(10),
        task(20),
        task(30, now - 3_600_001),
        task(40, now + 1),
        adaptTask(backendTask({ state: "failed", started_at: null })),
      ],
      now,
    );
    expect(result.completedPerHour).toBe(2);
    expect(result.p95Seconds).toBe(20);
    expect(result.averageQueueSeconds).toBe(2);
  });
  it("uses nearest-rank P95 and discloses bounded history", () => {
    const result = throughputMetrics(
      Array.from({ length: 200 }, (_, i) => task(i + 1)),
      now,
    );
    expect(result.p95Seconds).toBe(190);
    expect(result.historyLimited).toBe(true);
  });
  it("does not invent durations without complete timestamp evidence", () => {
    const result = throughputMetrics(
      [
        adaptTask(
          backendTask({
            state: "completed",
            finished_at: new Date(now).toISOString(),
            started_at: null,
          }),
        ),
      ],
      now,
    );
    expect(result.completedPerHour).toBe(1);
    expect(result.p95Seconds).toBeNull();
    expect(result.averageQueueSeconds).toBeNull();
  });
  it("keeps future robot categories research-only", () => {
    expect(
      ROBOT_CAPABILITY_ROADMAP.filter(
        (entry) => entry.status === "Research only",
      ),
    ).toHaveLength(3);
    expect(manualDriveError(createDemo(), now)).toContain("does not advertise");
  });
});
