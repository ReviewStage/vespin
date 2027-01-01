import { NodeFileSystem, NodePath } from "@effect/platform-node";
import { expect, it } from "@effect/vitest";
import { accountBearer } from "@repo/features";
import {
  PRODUCT_EVENT,
  PRODUCT_PLATFORM,
  PRODUCT_SWITCH_KIND,
  PRODUCT_SWITCH_OUTCOME,
} from "@repo/features/analytics";
import { temporaryDirectoryScoped } from "@repo/runtime/testing";
import { APP_SETTING_SCHEMA } from "@repo/settings";
import { Effect, Layer } from "effect";
import * as FetchHttpClient from "effect/http/FetchHttpClient";
import { composeSettings } from "../compose-settings.js";
import { SETTINGS_ACT_KIND } from "../contract/index.js";
import { AppIdentity } from "../effect/seams.js";
import { fixedAccountSource } from "../testing/fixed-account-source.js";
import { machineOver } from "../testing/host-machine.js";
import type { ActSender } from "./base.js";
import { settingsProcedures } from "./settings-procedures.js";
import { testActPort } from "./testing.js";

const PANEL: ActSender = { sender: Symbol("panel"), panel: true };

const settingsPort = Effect.gen(function* () {
  const stateRoot = yield* temporaryDirectoryScoped("settings-procedures-");
  const counted: string[] = [];

  const service: typeof globalThis.fetch = async (input, init) => {
    counted.push(await new Request(input, init).text());

    return new Response(null, { status: 204 });
  };

  const settings = yield* Effect.provide(
    composeSettings(),
    Layer.mergeAll(
      machineOver(stateRoot, { service: FetchHttpClient.layer }),
      fixedAccountSource(),
      Layer.succeed(AppIdentity, {
        appVersion: "1.2.3",
        packaged: false,
        platform: PRODUCT_PLATFORM.DESKTOP,
        machine: { os: "darwin", os_arch: "arm64" },
      }),
    ),
  );

  yield* settings.link({
    credential: accountBearer({
      readAccessToken: () => Effect.succeed("token-1"),
      refreshAccount: () => Effect.void,
      readAccountKey: () => Effect.succeed("ada@app.test"),
    }),
    readAccountKey: () => Effect.succeed("ada@app.test"),
    confirmAccount: () => Effect.void,
  });

  const loginItems: boolean[] = [];

  const port = testActPort(
    settingsProcedures({
      host: { settingsSnapshot: () => Effect.succeedNone },
      acts: settings.acts,
      reporterOf: () => "panel",
      lastSettings: () => undefined,
      applyLoginItem: (openAtLogin) => loginItems.push(openAtLogin),
    }),
  );

  yield* Effect.addFinalizer(() => Effect.sync(() => port.close()));

  const client = port.as(PANEL);

  const set = (field: "openAtLogin" | "usageData", value: boolean) =>
    Effect.promise(() => client[SETTINGS_ACT_KIND.SETTING_UPDATE]({ field, value }));

  const flush = Effect.provideService(settings.flushProductEvents, FetchHttpClient.Fetch, service);

  const show = (workspaceId: string) => settings.acts.SETTINGS_WORKSPACE_SHOW({ workspaceId });

  return { counted, flush, loginItems, record: settings.recordProductEvent, set, show };
}).pipe(Effect.provide(Layer.merge(NodeFileSystem.layer, NodePath.layer)));

it.effect("saving Open at login applies it to the login item, and no other setting does", () =>
  Effect.gen(function* () {
    const { loginItems, set } = yield* settingsPort;

    yield* set(APP_SETTING_SCHEMA.openAtLogin.field, true);
    yield* set(APP_SETTING_SCHEMA.usageData.field, true);
    yield* set(APP_SETTING_SCHEMA.openAtLogin.field, false);

    expect(loginItems).toEqual([true, false]);
  }),
);

const SWITCHED = {
  switch_kind: PRODUCT_SWITCH_KIND.WORKSPACE,
  switch_outcome: PRODUCT_SWITCH_OUTCOME.OK,
  switch_ms: 300,
} as const;

it.effect("saving Share usage data starts the counts at once, and turning it off stops them", () =>
  Effect.gen(function* () {
    const { counted, flush, record, set } = yield* settingsPort;

    yield* set(APP_SETTING_SCHEMA.usageData.field, true);
    record(PRODUCT_EVENT.SWITCH_END, SWITCHED);
    yield* flush;
    expect(counted).toHaveLength(1);
    expect(counted[0]).toContain(PRODUCT_EVENT.APP_LAUNCH);
    expect(counted[0]).toContain(PRODUCT_EVENT.SWITCH_END);

    yield* set(APP_SETTING_SCHEMA.usageData.field, false);
    yield* set(APP_SETTING_SCHEMA.openAtLogin.field, true);
    record(PRODUCT_EVENT.SWITCH_END, SWITCHED);
    yield* flush;
    expect(counted).toHaveLength(1);
  }),
);

it.effect("counts name the machine and the workspace on screen", () =>
  Effect.gen(function* () {
    const { counted, flush, set, show } = yield* settingsPort;

    yield* show("workspace-1");
    yield* set(APP_SETTING_SCHEMA.usageData.field, true);
    yield* flush;

    expect(JSON.parse(counted[0] ?? "{}")).toMatchObject({
      workspaceId: "workspace-1",
      build: { os: "darwin", os_arch: "arm64" },
    });
  }),
);
