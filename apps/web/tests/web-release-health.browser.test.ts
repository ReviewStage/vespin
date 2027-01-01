import { stateWith } from "@repo/panel/testing/app-state";
import { appStateQuery } from "@repo/panel/use-app-state";
import { appSettingsWire, settingsView } from "@repo/settings/testing";
import { captureSession, getClient, startSession } from "@sentry/browser";
import { QueryClient } from "@tanstack/react-query";
import { expect, test } from "vitest";
import { cdp } from "vitest/browser";
import { initWebSentry } from "../src/app/web-sentry-sdk";

const BUILD = { dsn: "https://key@sentry.test/1", environment: "test", release: "abc123" };

test("a tab's session reaches Sentry only while the member shares usage data", async ({
  onTestFinished,
}) => {
  const queryClient = new QueryClient();
  const sessions: unknown[] = [];

  const shareUsageData = (usageData: boolean) =>
    queryClient.setQueryData(
      appStateQuery.queryKey,
      stateWith({}, { settings: appSettingsWire(settingsView({ usageData })) }),
    );

  await cdp().send("Network.enable");
  onTestFinished(async () => {
    await cdp().send("Network.disable");
  });
  cdp().on("Network.requestWillBeSent", ({ request }) => {
    const [, item, payload] = request.postData?.split("\n") ?? [];

    if (new URL(request.url).pathname !== "/r8v3" || item === undefined) return;

    if (JSON.parse(item).type === "session") sessions.push(JSON.parse(payload ?? ""));
  });

  shareUsageData(true);
  initWebSentry(BUILD, queryClient);

  const opened = expect.objectContaining({
    init: true,
    status: "ok",
    attrs: expect.objectContaining({ release: BUILD.release, environment: BUILD.environment }),
  });

  await expect.poll(() => sessions).toEqual([opened]);

  shareUsageData(false);
  captureSession();
  await getClient()?.flush();

  shareUsageData(true);
  startSession();
  captureSession();
  await expect.poll(() => sessions.length).toBeGreaterThan(2);
  const closed = expect.objectContaining({ init: false, status: "exited" });
  expect(sessions).toEqual([opened, closed, opened]);
});
