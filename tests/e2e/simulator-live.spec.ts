import { expect, test } from "@playwright/test";

const base = process.env.SIMULATOR_TEST_URL;

test("isolated Gazebo backend completes browser-dispatched A/B navigation", async ({
  page,
}) => {
  test.skip(
    !base,
    "Set SIMULATOR_TEST_URL only for the isolated headless Gazebo stack.",
  );
  test.setTimeout(240_000);
  const robots = await (await page.request.get(`${base}/api/v1/robots`)).json();
  expect(robots[0].connected).toBe(true);
  const worldResponse = await page.request.get(`${base}/api/v1/world`);
  const world = worldResponse.ok() ? await worldResponse.json() : null;
  if (world) expect(world.adapter).toBe("gazebo");
  await page.goto("/settings");
  await page.getByRole("textbox", { name: "Backend server URL" }).fill(base!);
  await page
    .getByRole("button", { name: "Connect backend", exact: true })
    .click();
  await expect(
    page.getByText("Mode: Live API / Robot: robot_01", { exact: true }),
  ).toBeVisible();
  await page.getByRole("link", { name: "Overview", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Mission operations", exact: true }),
  ).toBeVisible();
  for (const [destination, label, defaultX, defaultY] of [
    ["station_b", "Station B", -14, 6],
    ["station_a", "Station A", -4, 0],
  ] as const) {
    const previous = await (
      await page.request.get(`${base}/api/v1/tasks?robot_id=robot_01&limit=200`)
    ).json();
    const previousIds = new Set(
      previous.map((task: { task_id: string }) => task.task_id),
    );
    const started = Date.now();
    await page
      .getByRole("button", { name: `Send to ${label}`, exact: true })
      .click();
    let accepted: { task_id: string; state: string } | undefined;
    await expect
      .poll(
        async () => {
          const history = await (
            await page.request.get(
              `${base}/api/v1/tasks?robot_id=robot_01&limit=200`,
            )
          ).json();
          accepted = history.find(
            (task: { task_id: string }) => !previousIds.has(task.task_id),
          );
          return accepted?.state;
        },
        { timeout: 100_000, intervals: [500, 1000] },
      )
      .toBe("completed");
    const current = (
      await (await page.request.get(`${base}/api/v1/robots`)).json()
    )[0];
    const station = world?.stations[destination] ?? {
      x: defaultX,
      y: defaultY,
    };
    const distance = Math.hypot(
      current.pose.x - station.x,
      current.pose.y - station.y,
    );
    expect(distance).toBeLessThanOrEqual(
      (world?.vehicle.goal_tolerance_m ?? 1) + 0.15,
    );
    await expect(
      page.getByText(/Latest task: completed/).first(),
    ).toBeVisible();
    console.log(
      `${destination}: ${(Date.now() - started) / 1000}s wall time, ${distance.toFixed(3)}m from goal`,
    );
  }
  await page.getByRole("link", { name: "Robots", exact: true }).click();
  if (!world) {
    await expect(
      page.getByRole("button", { name: "Drive forward", exact: true }),
    ).toBeDisabled();
    await expect(
      page.getByRole("button", { name: "Request robot stop", exact: true }),
    ).toBeDisabled();
  } else {
    const forward = page.getByRole("button", {
      name: "Drive forward",
      exact: true,
    });
    await expect(forward).toBeEnabled();
    await forward.scrollIntoViewIfNeeded();
    const bounds = await forward.boundingBox();
    await page.mouse.move(
      bounds!.x + bounds!.width / 2,
      bounds!.y + bounds!.height / 2,
    );
    await page.mouse.down();
    await expect
      .poll(async () => {
        const current = await (
          await page.request.get(`${base}/api/v1/world`)
        ).json();
        return current.telemetry.robot_01.control_mode;
      })
      .toBe("manual");
    await page.mouse.up();
    await expect
      .poll(async () => {
        const current = await (
          await page.request.get(`${base}/api/v1/world`)
        ).json();
        return current.telemetry.robot_01.control_mode;
      })
      .toBe("idle");
  }
});
