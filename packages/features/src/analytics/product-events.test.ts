import assert from "node:assert/strict";
import type { WireRecord } from "@repo/wire";
import { expect, test } from "vitest";
import { ATTACHMENT_REFUSAL_REASON } from "../attachment-bounds.js";
import { FORCED_SIGN_OUT_REASON } from "../auth-watch.js";
import {
  PRODUCT_ATTACHMENT_KIND,
  PRODUCT_CATCHUP_FALLBACK_REASON,
  PRODUCT_COMPRESS_OUTCOME,
  PRODUCT_CONTROL,
  PRODUCT_EVENT,
  PRODUCT_EVENT_PROPERTY,
  PRODUCT_EXPERIMENT,
  PRODUCT_EXPERIMENT_SCOPE,
  PRODUCT_FILE_PROTECTION,
  PRODUCT_HEADING_FROM,
  PRODUCT_JOURNEY,
  PRODUCT_KEPT_FALLBACK,
  PRODUCT_KEPT_OPEN_FAILURE,
  PRODUCT_KEPT_OPENED,
  PRODUCT_KEY_SURFACE,
  PRODUCT_LAUNCHED_IN,
  PRODUCT_LOAD_WINDOW,
  PRODUCT_MENTION_KIND,
  PRODUCT_MENTION_SOURCE,
  PRODUCT_NETWORK_TRANSITION,
  PRODUCT_NETWORK_TYPE,
  PRODUCT_OPEN_ORDER,
  PRODUCT_PAGE_DATA,
  PRODUCT_PAGE_VERSION,
  PRODUCT_PALETTE_FILTER,
  PRODUCT_PALETTE_KIND,
  PRODUCT_PICTURE_BYTES,
  PRODUCT_PICTURE_CACHE,
  PRODUCT_PICTURE_FROM,
  PRODUCT_PICTURE_KIND,
  PRODUCT_PROTECTED_DATA,
  PRODUCT_PUSH_ACTION,
  PRODUCT_PUSH_KIND,
  PRODUCT_PUSH_LAUNCH,
  PRODUCT_REPLY_KIND,
  PRODUCT_SCROLL_LIST,
  PRODUCT_SEND_KIND,
  PRODUCT_SEND_OUTCOME,
  PRODUCT_SETTING_VALUE,
  PRODUCT_STANDING_FIELD,
  PRODUCT_SURFACE,
  PRODUCT_SWITCH_KIND,
  PRODUCT_SWITCH_OUTCOME,
  PRODUCT_TASK_AFTER,
  PRODUCT_TRANSITION_KIND,
  PRODUCT_TRANSITION_OUTCOME,
  PRODUCT_UPDATE_GATE_STEP,
  productAttachmentSize,
  productDrawnMilliseconds,
  productEventBuildFromWire,
  productEventFromWire,
  productEventMachineOf,
  productFootprintMegabytes,
  productFrameCount,
  productHitchRate,
  productKeptMegabytes,
  productLagMilliseconds,
  productLaunchSeconds,
  productLoadCount,
  productLoadMilliseconds,
  productMentionKind,
  productOpenMilliseconds,
  productResumeCounted,
  productReturnHeld,
  productScreen,
  productSessionCountBucket,
  productSidecarKilobytes,
  productSlowFramePercent,
  productUptimeSeconds,
} from "./product-events.js";

const AT = Date.parse("2026-08-19T12:00:00.000Z");

test("prose cannot pass as a property value", () => {
  const prose = "codex — /Users/me/luke on feature/x";
  assert.equal(
    productEventFromWire({
      name: PRODUCT_EVENT.SEARCH_OPEN,
      at: AT,
      properties: { [PRODUCT_EVENT_PROPERTY.SEARCH_SURFACE]: prose },
    }),
    undefined,
  );
  assert.equal(
    productEventFromWire({
      name: PRODUCT_EVENT.APP_LAUNCH,
      at: AT,
      properties: { [PRODUCT_EVENT_PROPERTY.APP_VERSION]: "/Users/me/luke" },
    }),
    undefined,
  );
});

test("a deployment's commit names a build as a release version does, and a shorter hash does not", () => {
  const commit = "f580775ef9ece91b7ebc8ebac5430cc01d3699f5";

  assert.deepEqual(
    productEventFromWire({
      name: PRODUCT_EVENT.APP_LAUNCH,
      at: AT,
      properties: { [PRODUCT_EVENT_PROPERTY.APP_VERSION]: commit },
    }),
    {
      name: PRODUCT_EVENT.APP_LAUNCH,
      at: AT,
      properties: { [PRODUCT_EVENT_PROPERTY.APP_VERSION]: commit },
    },
  );
  assert.deepEqual(
    productEventBuildFromWire({ events: [], build: { app_version: commit, packaged: true } }),
    { app_version: commit, packaged: true },
  );
  assert.equal(
    productEventFromWire({
      name: PRODUCT_EVENT.APP_LAUNCH,
      at: AT,
      properties: { [PRODUCT_EVENT_PROPERTY.APP_VERSION]: commit.slice(0, 7) },
    }),
    undefined,
  );
});

test("the update gate is counted by its step and build, and by no other words", () => {
  const stepped = (properties: WireRecord) =>
    productEventFromWire({ name: PRODUCT_EVENT.UPDATE_GATE_STEP, at: AT, properties });

  for (const step of Object.values(PRODUCT_UPDATE_GATE_STEP)) {
    const properties = { update_gate_step: step, app_build: "112" };
    assert.deepEqual(stepped({ ...properties, email: "someone@example.test" }), {
      name: PRODUCT_EVENT.UPDATE_GATE_STEP,
      at: AT,
      properties,
    });
  }

  assert.equal(stepped({ update_gate_step: "someone@example.test" }), undefined);
});

test("nothing on the envelope survives except what the allowlist names", () => {
  const event = productEventFromWire({
    name: PRODUCT_EVENT.APP_LAUNCH,
    at: AT,
    distinct_id: "someone-else",
    $ip: "203.0.113.7",
    email: "someone@example.test",
    properties: {
      [PRODUCT_EVENT_PROPERTY.APP_VERSION]: "0.2.0",
      distinct_id: "someone-else",
      $set: { email: "someone@example.test" },
      $ip: "203.0.113.7",
    },
  });

  assert.deepEqual(event, {
    name: PRODUCT_EVENT.APP_LAUNCH,
    at: AT,
    properties: { [PRODUCT_EVENT_PROPERTY.APP_VERSION]: "0.2.0" },
  });
  expect(
    productEventFromWire({
      name: PRODUCT_EVENT.ACCOUNT_SIGN_IN,
      at: AT,
      properties: { email: "someone@example.test" },
    }),
  ).toEqual({ name: PRODUCT_EVENT.ACCOUNT_SIGN_IN, at: AT, properties: {} });
});

test("an experiment's switch is counted by its key, on or off, and whose choice it was, and by nothing it does not list", () => {
  const toggled = {
    [PRODUCT_EVENT_PROPERTY.EXPERIMENT]: PRODUCT_EXPERIMENT.QUIET_TASK_NUDGES,
    [PRODUCT_EVENT_PROPERTY.SETTING_VALUE]: PRODUCT_SETTING_VALUE.ON,
  };

  const workspace = {
    ...toggled,
    [PRODUCT_EVENT_PROPERTY.EXPERIMENT_SCOPE]: PRODUCT_EXPERIMENT_SCOPE.WORKSPACE,
  };

  assert.deepEqual(
    productEventFromWire({ name: PRODUCT_EVENT.EXPERIMENT_TOGGLE, at: AT, properties: workspace }),
    { name: PRODUCT_EVENT.EXPERIMENT_TOGGLE, at: AT, properties: workspace },
  );
  assert.equal(
    productEventFromWire({ name: PRODUCT_EVENT.EXPERIMENT_TOGGLE, at: AT, properties: toggled }),
    undefined,
  );
  assert.equal(
    productEventFromWire({
      name: PRODUCT_EVENT.EXPERIMENT_TOGGLE,
      at: AT,
      properties: { ...workspace, [PRODUCT_EVENT_PROPERTY.EXPERIMENT]: "browser" },
    }),
    undefined,
  );
});

test("a mirror's failure travels its wait on a rung, never as the raw time", () => {
  const failed = {
    [PRODUCT_EVENT_PROPERTY.MIRROR_STEP]: "worktree",
    [PRODUCT_EVENT_PROPERTY.MIRROR_FAILURE]: "exited",
    [PRODUCT_EVENT_PROPERTY.ATTEMPT]: 2,
    [PRODUCT_EVENT_PROPERTY.ELAPSED_SECONDS]: 120,
  };

  assert.deepEqual(
    productEventFromWire({ name: PRODUCT_EVENT.MIRROR_FAIL, at: AT, properties: failed }),
    { name: PRODUCT_EVENT.MIRROR_FAIL, at: AT, properties: failed },
  );
  assert.equal(
    productEventFromWire({
      name: PRODUCT_EVENT.MIRROR_FAIL,
      at: AT,
      properties: { ...failed, [PRODUCT_EVENT_PROPERTY.ELAPSED_SECONDS]: 137 },
    }),
    undefined,
  );
});

test("a launch travels its time to the first rows on a rung, never as the raw time, and nothing else", () => {
  assert.equal(productLaunchSeconds(6_400), 5);
  assert.equal(productLaunchSeconds(700), 0.6);
  assert.equal(productLaunchSeconds(150), 0);
  assert.deepEqual(
    productEventFromWire({
      name: PRODUCT_EVENT.APP_READY,
      at: AT,
      properties: { [PRODUCT_EVENT_PROPERTY.LAUNCH_SECONDS]: 5, rows: 639 },
    }),
    {
      name: PRODUCT_EVENT.APP_READY,
      at: AT,
      properties: { [PRODUCT_EVENT_PROPERTY.LAUNCH_SECONDS]: 5 },
    },
  );
  assert.equal(
    productEventFromWire({
      name: PRODUCT_EVENT.APP_READY,
      at: AT,
      properties: { [PRODUCT_EVENT_PROPERTY.LAUNCH_SECONDS]: 6.4 },
    }),
    undefined,
  );
});

test("a launch may add how long it took from its process's start, how long its process took to start React Native, when its bundle evaluated, its screens first committed, their first frame showed and its first rows drew, how long JavaScript was held on the way to the screens, its account was read, its local copy opened, its host was composed and stood, its screens first drew, its kept collections opened, its kept Inbox was told and its rows first read, its Inbox's catch-up was sent and answered, its Inbox was first grouped, the app first came active, and how many documents it took, which rows it first showed, its build number, what it waited from, where it landed and whether it was its build's first launch, each read strictly", () => {
  const phases = {
    [PRODUCT_EVENT_PROPERTY.LAUNCH_SECONDS]: 8,
    [PRODUCT_EVENT_PROPERTY.STANDING_SECONDS]: 5,
    [PRODUCT_EVENT_PROPERTY.PROCESS_SECONDS]: 13,
    [PRODUCT_EVENT_PROPERTY.NATIVE_SECONDS]: 0.6,
    [PRODUCT_EVENT_PROPERTY.EVALUATED_SECONDS]: 0,
    [PRODUCT_EVENT_PROPERTY.COMMITTED_SECONDS]: 0.4,
    [PRODUCT_EVENT_PROPERTY.FIRST_FRAME_SECONDS]: 0.6,
    [PRODUCT_EVENT_PROPERTY.SCREENS_LONG_TASKS]: 3,
    [PRODUCT_EVENT_PROPERTY.SCREENS_LONG_TASK_MS]: 700,
    [PRODUCT_EVENT_PROPERTY.ROWS_DRAWN_SECONDS]: 1.25,
    [PRODUCT_EVENT_PROPERTY.ACCOUNT_SECONDS]: 1,
    [PRODUCT_EVENT_PROPERTY.LOCAL_SECONDS]: 2,
    [PRODUCT_EVENT_PROPERTY.STARTED_SECONDS]: 3,
    [PRODUCT_EVENT_PROPERTY.INBOX_SECONDS]: 5,
    [PRODUCT_EVENT_PROPERTY.SCREENS_SECONDS]: 0.4,
    [PRODUCT_EVENT_PROPERTY.KEPT_SECONDS]: 1,
    [PRODUCT_EVENT_PROPERTY.KEPT_TOLD_SECONDS]: 2,
    [PRODUCT_EVENT_PROPERTY.KEPT_ROWS_SECONDS]: 3,
    [PRODUCT_EVENT_PROPERTY.INBOX_SENT_SECONDS]: 3,
    [PRODUCT_EVENT_PROPERTY.INBOX_ANSWERED_SECONDS]: 5,
    [PRODUCT_EVENT_PROPERTY.ACTIVE_SECONDS]: 13,
    [PRODUCT_EVENT_PROPERTY.DELIVERIES]: 5,
    [PRODUCT_EVENT_PROPERTY.APP_BUILD]: "52",
    [PRODUCT_EVENT_PROPERTY.FIRST_ROWS]: "feed",
    [PRODUCT_EVENT_PROPERTY.READY_AFTER]: "sign_in",
    [PRODUCT_EVENT_PROPERTY.LANDING]: "home",
    [PRODUCT_EVENT_PROPERTY.BUILD_LAUNCH]: "first",
  };

  assert.deepEqual(
    productEventFromWire({ name: PRODUCT_EVENT.APP_READY, at: AT, properties: phases }),
    { name: PRODUCT_EVENT.APP_READY, at: AT, properties: phases },
  );
  assert.equal(
    productEventFromWire({
      name: PRODUCT_EVENT.APP_READY,
      at: AT,
      properties: { ...phases, [PRODUCT_EVENT_PROPERTY.DELIVERIES]: 7 },
    }),
    undefined,
  );
  assert.equal(
    productEventFromWire({
      name: PRODUCT_EVENT.APP_READY,
      at: AT,
      properties: { ...phases, [PRODUCT_EVENT_PROPERTY.APP_BUILD]: "52 beta" },
    }),
    undefined,
  );
  assert.equal(
    productEventFromWire({
      name: PRODUCT_EVENT.APP_READY,
      at: AT,
      properties: { ...phases, [PRODUCT_EVENT_PROPERTY.LANDING]: "settings" },
    }),
    undefined,
  );
});

test("a launch with no Inbox 10 s in travels the phases it reached and where each first read stood, each from its set, and refuses any other word", () => {
  const stood = {
    [PRODUCT_EVENT_PROPERTY.READY_AFTER]: "launch",
    [PRODUCT_EVENT_PROPERTY.INBOX_READ]: "out",
    [PRODUCT_EVENT_PROPERTY.TASKS_READ]: "kept",
    [PRODUCT_EVENT_PROPERTY.WORKSPACES_READ]: "answered",
    [PRODUCT_EVENT_PROPERTY.NATIVE_SECONDS]: 0.8,
    [PRODUCT_EVENT_PROPERTY.COMMITTED_SECONDS]: 1.5,
    [PRODUCT_EVENT_PROPERTY.LANDING]: "other",
    [PRODUCT_EVENT_PROPERTY.BUILD_LAUNCH]: "later",
    [PRODUCT_EVENT_PROPERTY.STARTED_SECONDS]: 1,
    [PRODUCT_EVENT_PROPERTY.SCREENS_SECONDS]: 2,
    [PRODUCT_EVENT_PROPERTY.KEPT_TOLD_SECONDS]: 1,
    [PRODUCT_EVENT_PROPERTY.INBOX_SENT_SECONDS]: 2,
    [PRODUCT_EVENT_PROPERTY.GATE_TASKS_SECONDS]: 1,
    [PRODUCT_EVENT_PROPERTY.GATE_WORKSPACES_SECONDS]: 2,
    [PRODUCT_EVENT_PROPERTY.DELIVERIES]: 5,
    [PRODUCT_EVENT_PROPERTY.APP_BUILD]: "79",
  };

  assert.deepEqual(
    productEventFromWire({ name: PRODUCT_EVENT.APP_NOT_READY, at: AT, properties: stood }),
    { name: PRODUCT_EVENT.APP_NOT_READY, at: AT, properties: stood },
  );
  assert.equal(
    productEventFromWire({
      name: PRODUCT_EVENT.APP_NOT_READY,
      at: AT,
      properties: { ...stood, [PRODUCT_EVENT_PROPERTY.INBOX_READ]: "failed: 503 from /api/inbox" },
    }),
    undefined,
  );
});

test("rows a read dropped travel as their kind and a count on a rung, never a raw count or another word", () => {
  const dropped = {
    [PRODUCT_EVENT_PROPERTY.ROW_KIND]: "task_list_agents",
    [PRODUCT_EVENT_PROPERTY.DROPPED]: 5,
  };

  assert.deepEqual(
    productEventFromWire({ name: PRODUCT_EVENT.ROWS_DROPPED, at: AT, properties: dropped }),
    { name: PRODUCT_EVENT.ROWS_DROPPED, at: AT, properties: dropped },
  );
  assert.equal(
    productEventFromWire({
      name: PRODUCT_EVENT.ROWS_DROPPED,
      at: AT,
      properties: { ...dropped, [PRODUCT_EVENT_PROPERTY.DROPPED]: 4391 },
    }),
    undefined,
  );
  assert.equal(
    productEventFromWire({
      name: PRODUCT_EVENT.ROWS_DROPPED,
      at: AT,
      properties: { ...dropped, [PRODUCT_EVENT_PROPERTY.ROW_KIND]: "agents of task-1" },
    }),
    undefined,
  );
});

test("a kept store's size travels as megabytes on a rung and its evictions as a count, never raw bytes", () => {
  assert.equal(productKeptMegabytes(0), 0);
  assert.equal(productKeptMegabytes(512 * 1024), 0);
  assert.equal(productKeptMegabytes(103 * 1024 * 1024), 100);
  assert.equal(productKeptMegabytes(900 * 1024 * 1024), 800);

  const size = {
    [PRODUCT_EVENT_PROPERTY.KEPT_MB]: 100,
    [PRODUCT_EVENT_PROPERTY.EVICTED_KINDS]: 2,
  };

  assert.deepEqual(
    productEventFromWire({ name: PRODUCT_EVENT.KEPT_SIZE, at: AT, properties: size }),
    { name: PRODUCT_EVENT.KEPT_SIZE, at: AT, properties: size },
  );
  assert.equal(
    productEventFromWire({
      name: PRODUCT_EVENT.KEPT_SIZE,
      at: AT,
      properties: { ...size, [PRODUCT_EVENT_PROPERTY.KEPT_MB]: 107_941_888 },
    }),
    undefined,
  );
});

test("a kept store's open may say whether its launch began in front or in the background, and no other word", () => {
  const opened = {
    [PRODUCT_EVENT_PROPERTY.FILE_PROTECTION]: PRODUCT_FILE_PROTECTION.UNTIL_FIRST_UNLOCK,
    [PRODUCT_EVENT_PROPERTY.PROTECTED_DATA]: PRODUCT_PROTECTED_DATA.AVAILABLE,
    [PRODUCT_EVENT_PROPERTY.KEPT_OPENED]: PRODUCT_KEPT_OPENED.OPENED,
  };

  const sent = (properties: Readonly<Record<string, string>>) => ({
    name: PRODUCT_EVENT.KEPT_OPEN,
    at: AT,
    properties: { ...opened, ...properties },
  });

  assert.deepEqual(productEventFromWire(sent({})), sent({}));

  for (const launchedIn of Object.values(PRODUCT_LAUNCHED_IN)) {
    const event = sent({ [PRODUCT_EVENT_PROPERTY.LAUNCHED_IN]: launchedIn });
    assert.deepEqual(productEventFromWire(event), event);
  }

  assert.equal(
    productEventFromWire(sent({ [PRODUCT_EVENT_PROPERTY.LAUNCHED_IN]: "/state/kept.sqlite" })),
    undefined,
  );
  assert.deepEqual(productEventFromWire(sent({ file: "/state/kept.sqlite" })), sent({}));
});

test("a kept store that did not open travels with a listed reason and fallback, and never a path, a query, an account, or an error's words", () => {
  const failed = (properties: Readonly<Record<string, string>>) => ({
    name: PRODUCT_EVENT.KEPT_OPEN,
    at: AT,
    properties: { [PRODUCT_EVENT_PROPERTY.KEPT_OPENED]: PRODUCT_KEPT_OPENED.FAILED, ...properties },
  });

  for (const reason of Object.values(PRODUCT_KEPT_OPEN_FAILURE)) {
    for (const fallback of Object.values(PRODUCT_KEPT_FALLBACK)) {
      const event = failed({
        [PRODUCT_EVENT_PROPERTY.FAILURE_REASON]: reason,
        [PRODUCT_EVENT_PROPERTY.FALLBACK]: fallback,
      });

      assert.deepEqual(
        productEventFromWire({
          ...event,
          properties: {
            ...event.properties,
            path: "/state/accounts/user-dana/collections.sqlite",
            sql: "SELECT * FROM row",
            account: "user-dana",
            error: "database is locked",
          },
        }),
        event,
      );
    }
  }

  for (const property of [PRODUCT_EVENT_PROPERTY.FAILURE_REASON, PRODUCT_EVENT_PROPERTY.FALLBACK]) {
    assert.equal(productEventFromWire(failed({ [property]: "database is locked" })), undefined);
  }
});

test("a kept store's files travel on rungs with how its checkpoint went, never as raw bytes or a path", () => {
  assert.equal(productSidecarKilobytes(0), 0);
  assert.equal(productSidecarKilobytes(32 * 1024), 32);
  assert.equal(productSidecarKilobytes(4_152_992), 2048);

  const size = {
    name: PRODUCT_EVENT.KEPT_SIZE,
    at: AT,
    properties: {
      [PRODUCT_EVENT_PROPERTY.KEPT_MB]: 100,
      [PRODUCT_EVENT_PROPERTY.EVICTED_KINDS]: 0,
      [PRODUCT_EVENT_PROPERTY.DATABASE_MB]: 100,
      [PRODUCT_EVENT_PROPERTY.WAL_KB]: 4096,
      [PRODUCT_EVENT_PROPERTY.SHM_KB]: 32,
      [PRODUCT_EVENT_PROPERTY.CHECKPOINT_MS]: 16,
      [PRODUCT_EVENT_PROPERTY.CHECKPOINT_OUTCOME]: "partial",
      [PRODUCT_EVENT_PROPERTY.APP_BUILD]: "52",
    },
  };

  assert.deepEqual(productEventFromWire(size), size);
  assert.deepEqual(
    productEventFromWire({ ...size, properties: { ...size.properties, path: "/accounts/a" } }),
    size,
  );

  for (const raw of [
    { [PRODUCT_EVENT_PROPERTY.WAL_KB]: 4_152_992 },
    { [PRODUCT_EVENT_PROPERTY.CHECKPOINT_OUTCOME]: "/accounts/a is locked" },
  ])
    assert.equal(
      productEventFromWire({ ...size, properties: { ...size.properties, ...raw } }),
      undefined,
    );
});

test("the iOS app's memory footprint travels as megabytes on a rung, never the raw reading", () => {
  assert.equal(productFootprintMegabytes(49.9), 0);
  assert.equal(productFootprintMegabytes(287.4), 250);
  assert.equal(productFootprintMegabytes(9000), 3000);

  const footprint = {
    name: PRODUCT_EVENT.APP_FOOTPRINT,
    at: AT,
    properties: {
      [PRODUCT_EVENT_PROPERTY.FOOTPRINT_MB]: 250,
      [PRODUCT_EVENT_PROPERTY.APP_BUILD]: "52",
      [PRODUCT_EVENT_PROPERTY.UPTIME_SECONDS]: 7200,
    },
  };

  assert.deepEqual(productEventFromWire(footprint), footprint);
  assert.equal(
    productEventFromWire({
      ...footprint,
      properties: { ...footprint.properties, [PRODUCT_EVENT_PROPERTY.FOOTPRINT_MB]: 287.4 },
    }),
    undefined,
  );
});

test("a token renewal travels its outcome and its time on a rung, never raw and never a word of its own", () => {
  const renewal = {
    name: PRODUCT_EVENT.ACCOUNT_RENEWAL,
    at: AT,
    properties: {
      [PRODUCT_EVENT_PROPERTY.RENEWAL_OUTCOME]: "ok",
      [PRODUCT_EVENT_PROPERTY.RENEWAL_SECONDS]: 0.4,
    },
  };

  assert.deepEqual(
    productEventFromWire({
      ...renewal,
      properties: { ...renewal.properties, refresh_token: "secret" },
    }),
    renewal,
  );

  for (const wrong of [
    { [PRODUCT_EVENT_PROPERTY.RENEWAL_SECONDS]: 0.437 },
    { [PRODUCT_EVENT_PROPERTY.RENEWAL_OUTCOME]: "invalid_grant: secret" },
  ])
    assert.equal(
      productEventFromWire({ ...renewal, properties: { ...renewal.properties, ...wrong } }),
      undefined,
    );
});

test("a forced sign-out travels only its listed reason, never a token, email, id, or error", () => {
  const signedOut = {
    name: PRODUCT_EVENT.ACCOUNT_FORCED_SIGN_OUT,
    at: AT,
    properties: {
      [PRODUCT_EVENT_PROPERTY.FORCED_SIGN_OUT_REASON]: FORCED_SIGN_OUT_REASON.SESSION_ENDED,
    },
  };

  const naming = {
    access_token: "secret",
    cookie: "session=secret",
    email: "dana@example.com",
    accountId: "user-1",
    workspaceId: "4b1c6f0e-2f0a-4c1e-9d1a-0c2b9e1f7a3d",
    error: "invalid_grant: secret",
  };

  assert.deepEqual(
    productEventFromWire({ ...signedOut, properties: { ...signedOut.properties, ...naming } }),
    signedOut,
  );
  assert.equal(
    productEventFromWire({
      ...signedOut,
      properties: { [PRODUCT_EVENT_PROPERTY.FORCED_SIGN_OUT_REASON]: naming.error },
    }),
    undefined,
  );
});

test("a held client switch travels only a rung of how many writes were queued", () => {
  const held = {
    name: PRODUCT_EVENT.CLIENT_SWITCH_HELD,
    at: AT,
    properties: { [PRODUCT_EVENT_PROPERTY.QUEUED_WRITES]: 2 },
  };

  assert.deepEqual(productEventFromWire(held), held);
  assert.equal(
    productEventFromWire({ ...held, properties: { [PRODUCT_EVENT_PROPERTY.QUEUED_WRITES]: 3 } }),
    undefined,
  );
});

test("a switch travels its closed kind, outcome, duration rung, and build, never a name, slug, email, or id", () => {
  const ended = {
    name: PRODUCT_EVENT.SWITCH_END,
    at: AT,
    properties: {
      [PRODUCT_EVENT_PROPERTY.SWITCH_KIND]: PRODUCT_SWITCH_KIND.WORKSPACE,
      [PRODUCT_EVENT_PROPERTY.SWITCH_OUTCOME]: PRODUCT_SWITCH_OUTCOME.OK,
      [PRODUCT_EVENT_PROPERTY.SWITCH_MS]: 300,
      [PRODUCT_EVENT_PROPERTY.APP_BUILD]: "80",
    },
  };

  const naming = {
    workspaceId: "4b1c6f0e-2f0a-4c1e-9d1a-0c2b9e1f7a3d",
    workspace_name: "Acme Rockets",
    slug: "acme-rockets",
    email: "dana@example.com",
  };

  assert.deepEqual(productEventFromWire(ended), ended);
  assert.deepEqual(
    productEventFromWire({ ...ended, properties: { ...ended.properties, ...naming } }),
    ended,
  );

  for (const refused of [
    { [PRODUCT_EVENT_PROPERTY.SWITCH_KIND]: "Acme Rockets" },
    { [PRODUCT_EVENT_PROPERTY.SWITCH_OUTCOME]: "dana@example.com" },
    { [PRODUCT_EVENT_PROPERTY.SWITCH_MS]: 312.5 },
  ]) {
    assert.equal(
      productEventFromWire({ ...ended, properties: { ...ended.properties, ...refused } }),
      undefined,
    );
  }
});

test("a network transition travels its closed kind, types, rungs, and build, never a network's name, address, or carrier", () => {
  const online = {
    name: PRODUCT_EVENT.NETWORK_TRANSITION,
    at: AT,
    properties: {
      [PRODUCT_EVENT_PROPERTY.NETWORK_TRANSITION]: PRODUCT_NETWORK_TRANSITION.ONLINE,
      [PRODUCT_EVENT_PROPERTY.NETWORK_FROM]: PRODUCT_NETWORK_TYPE.NONE,
      [PRODUCT_EVENT_PROPERTY.NETWORK_TO]: PRODUCT_NETWORK_TYPE.WIFI,
      [PRODUCT_EVENT_PROPERTY.OFFLINE_SECONDS]: 60,
      [PRODUCT_EVENT_PROPERTY.ONLINE_RECONNECT_MS]: 2000,
      [PRODUCT_EVENT_PROPERTY.APP_BUILD]: "80",
    },
  };

  const naming = {
    ssid: "Home Network",
    bssid: "aa:bb:cc:dd:ee:ff",
    ipAddress: "192.0.2.14",
    subnet: "255.255.255.0",
    carrier: "Example Mobile",
    url: "wss://relay.test/live",
  };

  assert.deepEqual(productEventFromWire(online), online);
  assert.deepEqual(
    productEventFromWire({ ...online, properties: { ...online.properties, ...naming } }),
    online,
  );

  for (const refused of [
    { [PRODUCT_EVENT_PROPERTY.NETWORK_TRANSITION]: "flap" },
    { [PRODUCT_EVENT_PROPERTY.NETWORK_FROM]: naming.carrier },
    { [PRODUCT_EVENT_PROPERTY.NETWORK_TO]: naming.ssid },
    { [PRODUCT_EVENT_PROPERTY.OFFLINE_SECONDS]: 72.4 },
    { [PRODUCT_EVENT_PROPERTY.ONLINE_RECONNECT_MS]: 2312.5 },
  ]) {
    assert.equal(
      productEventFromWire({ ...online, properties: { ...online.properties, ...refused } }),
      undefined,
    );
  }
});

test("changes refused after an offline spell travel as a rung, a listed network, and where, never what was written or on which network", () => {
  const refused = {
    name: PRODUCT_EVENT.WRITE_OFFLINE_REFUSED,
    at: AT,
    properties: {
      [PRODUCT_EVENT_PROPERTY.REFUSED_WRITES]: 2,
      [PRODUCT_EVENT_PROPERTY.NETWORK_TYPE]: PRODUCT_NETWORK_TYPE.WIFI,
      [PRODUCT_EVENT_PROPERTY.INTERNET_REACHABLE]: false,
      [PRODUCT_EVENT_PROPERTY.SCREEN]: "/tasks/[id]",
      [PRODUCT_EVENT_PROPERTY.SURFACE]: PRODUCT_SURFACE.TASK,
      [PRODUCT_EVENT_PROPERTY.APP_BUILD]: "80",
    },
  };

  const personal = {
    taskId: "4b1c6f0e-2f0a-4c1e-9d1a-0c2b9e1f7a3d",
    change: "Rename to Acme launch",
    ssid: "Home Network",
    ipAddress: "192.0.2.14",
    carrier: "Example Mobile",
  };

  assert.deepEqual(
    productEventFromWire({ ...refused, properties: { ...refused.properties, ...personal } }),
    refused,
  );

  for (const unlisted of [
    { [PRODUCT_EVENT_PROPERTY.REFUSED_WRITES]: 3 },
    { [PRODUCT_EVENT_PROPERTY.NETWORK_TYPE]: personal.ssid },
    { [PRODUCT_EVENT_PROPERTY.INTERNET_REACHABLE]: personal.ipAddress },
    { [PRODUCT_EVENT_PROPERTY.SCREEN]: personal.change },
    { [PRODUCT_EVENT_PROPERTY.SURFACE]: personal.change },
  ]) {
    assert.equal(
      productEventFromWire({ ...refused, properties: { ...refused.properties, ...unlisted } }),
      undefined,
    );
  }
});

test("a sync outage travels as rungs and a catch-up fallback as a listed reason, and nothing else travels with them", () => {
  const disconnect = { name: PRODUCT_EVENT.SYNC_DISCONNECT, at: AT, properties: {} };

  const reconnect = {
    name: PRODUCT_EVENT.SYNC_RECONNECT,
    at: AT,
    properties: {
      [PRODUCT_EVENT_PROPERTY.ATTEMPT]: 2,
      [PRODUCT_EVENT_PROPERTY.OFFLINE_SECONDS]: 60,
    },
  };

  const fallback = {
    name: PRODUCT_EVENT.SYNC_CATCHUP_FALLBACK,
    at: AT,
    properties: {
      [PRODUCT_EVENT_PROPERTY.CATCHUP_FALLBACK_REASON]: PRODUCT_CATCHUP_FALLBACK_REASON.STALLED,
    },
  };

  const personal = { workspace: "Acme", token: "secret", error: "ECONNRESET at 10.0.0.1" };

  for (const event of [disconnect, reconnect, fallback]) {
    assert.deepEqual(
      productEventFromWire({ ...event, properties: { ...event.properties, ...personal } }),
      event,
    );
  }

  for (const [event, property, raw] of [
    [reconnect, PRODUCT_EVENT_PROPERTY.ATTEMPT, 3],
    [reconnect, PRODUCT_EVENT_PROPERTY.OFFLINE_SECONDS, 72.4],
    [fallback, PRODUCT_EVENT_PROPERTY.CATCHUP_FALLBACK_REASON, "ECONNRESET at 10.0.0.1"],
  ] as const) {
    assert.equal(
      productEventFromWire({ ...event, properties: { ...event.properties, [property]: raw } }),
      undefined,
    );
  }
});

test("a failed panel, a lost host, and a stuck panel travel as a surface, a recovery, and a rung, and nothing else travels with them", () => {
  const recovered = { [PRODUCT_EVENT_PROPERTY.RECOVERED]: false };

  const boundary = {
    name: PRODUCT_EVENT.APP_ERROR_BOUNDARY,
    at: AT,
    properties: { ...recovered, [PRODUCT_EVENT_PROPERTY.SURFACE]: PRODUCT_SURFACE.PANEL },
  };

  const lost = { name: PRODUCT_EVENT.HOST_PROCESS_LOST, at: AT, properties: recovered };

  const unresponsive = {
    name: PRODUCT_EVENT.PANEL_UNRESPONSIVE,
    at: AT,
    properties: { ...recovered, [PRODUCT_EVENT_PROPERTY.ELAPSED_SECONDS]: 15 },
  };

  const personal = {
    message: "Cannot read /Users/me/acme/plan.md",
    stack: "Error: at /Users/me/acme/index.ts:1:1",
    document: "index.html",
  };

  for (const event of [boundary, lost, unresponsive]) {
    assert.deepEqual(
      productEventFromWire({ ...event, properties: { ...event.properties, ...personal } }),
      event,
    );
    assert.equal(productEventFromWire({ ...event, properties: personal }), undefined);
  }

  for (const [event, property, raw] of [
    [boundary, PRODUCT_EVENT_PROPERTY.SURFACE, "/Users/me/acme"],
    [lost, PRODUCT_EVENT_PROPERTY.RECOVERED, "exited with code 9"],
    [unresponsive, PRODUCT_EVENT_PROPERTY.ELAPSED_SECONDS, 17.2],
  ] as const) {
    assert.equal(
      productEventFromWire({ ...event, properties: { ...event.properties, [property]: raw } }),
      undefined,
    );
  }
});

test("a retried failure and a shown one travel only their listed words, screen template and build", () => {
  const context = {
    [PRODUCT_EVENT_PROPERTY.SCREEN]: "/tasks/[id]",
    [PRODUCT_EVENT_PROPERTY.APP_BUILD]: "412",
  };

  const boundary = { [PRODUCT_EVENT_PROPERTY.SURFACE]: PRODUCT_SURFACE.HOST, ...context };

  const shown = {
    [PRODUCT_EVENT_PROPERTY.FAILURE_SURFACE]: "act",
    [PRODUCT_EVENT_PROPERTY.FAILURE_KIND]: "unexpected",
    [PRODUCT_EVENT_PROPERTY.FAILURE_CODE]: "network",
    ...context,
  };

  const personal = { message: "Cannot read https://example.com/acme?token=abc", stack: "at acme" };

  for (const [name, properties] of [
    [PRODUCT_EVENT.APP_ERROR_BOUNDARY, { ...boundary, recovered: false }],
    [PRODUCT_EVENT.APP_ERROR_RETRY, { ...boundary, recovered: true }],
    [PRODUCT_EVENT.FAILURE_SHOWN, shown],
  ] as const) {
    assert.deepEqual(
      productEventFromWire({ name, at: AT, properties: { ...properties, ...personal } }),
      { name, at: AT, properties },
    );
  }

  for (const property of [
    PRODUCT_EVENT_PROPERTY.FAILURE_SURFACE,
    PRODUCT_EVENT_PROPERTY.FAILURE_KIND,
    PRODUCT_EVENT_PROPERTY.FAILURE_CODE,
    PRODUCT_EVENT_PROPERTY.SCREEN,
  ]) {
    assert.equal(
      productEventFromWire({
        name: PRODUCT_EVENT.FAILURE_SHOWN,
        at: AT,
        properties: { ...shown, [property]: personal.message },
      }),
      undefined,
    );
  }
});

test("a launch's load travels its held thread and its one-by-one reads as counts and times on rungs, never raw, and nothing else", () => {
  assert.equal(productLoadCount(0), 0);
  assert.equal(productLoadCount(2), 1);
  assert.equal(productLoadCount(419), 300);
  assert.equal(productLoadMilliseconds(180), 0);
  assert.equal(productLoadMilliseconds(4200), 2000);
  assert.equal(productLoadMilliseconds(240_000), 120_000);

  const load = {
    [PRODUCT_EVENT_PROPERTY.LONG_TASKS]: 100,
    [PRODUCT_EVENT_PROPERTY.LONG_TASK_MS]: 30_000,
    [PRODUCT_EVENT_PROPERTY.COLD_READS]: 300,
    [PRODUCT_EVENT_PROPERTY.COLD_READ_MS]: 10_000,
    [PRODUCT_EVENT_PROPERTY.LOAD_WINDOW]: PRODUCT_LOAD_WINDOW.WHOLE,
    [PRODUCT_EVENT_PROPERTY.APP_BUILD]: "82",
  };

  assert.deepEqual(
    productEventFromWire({
      name: PRODUCT_EVENT.LAUNCH_LOAD,
      at: AT,
      properties: { ...load, taskId: "4b1c6f0e-2f0a-4c1e-9d1a-0c2b9e1f7a3d" },
    }),
    { name: PRODUCT_EVENT.LAUNCH_LOAD, at: AT, properties: load },
  );
  assert.equal(
    productEventFromWire({
      name: PRODUCT_EVENT.LAUNCH_LOAD,
      at: AT,
      properties: { ...load, [PRODUCT_EVENT_PROPERTY.LONG_TASKS]: 137 },
    }),
    undefined,
  );
  assert.equal(
    productEventFromWire({
      name: PRODUCT_EVENT.LAUNCH_LOAD,
      at: AT,
      properties: { ...load, [PRODUCT_EVENT_PROPERTY.COLD_READ_MS]: 4321 },
    }),
    undefined,
  );

  assert.equal(productResumeCounted(20_000, 180_000), false);
  assert.equal(productResumeCounted(240_000, 180_000), true);

  assert.deepEqual(
    productReturnHeld(
      [
        { startTime: 900, duration: 400 },
        { startTime: 1_000, duration: 300 },
        { startTime: 5_000, duration: 1_200 },
        { startTime: 20_000, duration: 90_000 },
        { startTime: 61_000, duration: 2_000 },
      ],
      { from: 1_000, to: 61_000, cameBack: 100_000 },
    ),
    { count: 2, ms: 1_500, longest: 1_200 },
  );

  const resume = {
    [PRODUCT_EVENT_PROPERTY.LONG_TASKS]: 10,
    [PRODUCT_EVENT_PROPERTY.LONG_TASK_MS]: 30_000,
    [PRODUCT_EVENT_PROPERTY.LONGEST_TASK_MS]: 10_000,
    [PRODUCT_EVENT_PROPERTY.DELIVERIES]: 5,
    [PRODUCT_EVENT_PROPERTY.AWAY_SECONDS]: 300,
    [PRODUCT_EVENT_PROPERTY.LOAD_WINDOW]: PRODUCT_LOAD_WINDOW.WHOLE,
    [PRODUCT_EVENT_PROPERTY.APP_BUILD]: "96",
  };

  assert.deepEqual(
    productEventFromWire({
      name: PRODUCT_EVENT.RESUME_LOAD,
      at: AT,
      properties: { ...resume, agentId: "4b1c6f0e-2f0a-4c1e-9d1a-0c2b9e1f7a3d" },
    }),
    { name: PRODUCT_EVENT.RESUME_LOAD, at: AT, properties: resume },
  );

  const timed = {
    ...resume,
    [PRODUCT_EVENT_PROPERTY.RECONNECT_MS]: productLagMilliseconds(640),
    [PRODUCT_EVENT_PROPERTY.FRESH_MS]: productLagMilliseconds(1_240),
  };

  assert.deepEqual(
    productEventFromWire({ name: PRODUCT_EVENT.RESUME_LOAD, at: AT, properties: timed }),
    { name: PRODUCT_EVENT.RESUME_LOAD, at: AT, properties: timed },
  );

  for (const property of [PRODUCT_EVENT_PROPERTY.RECONNECT_MS, PRODUCT_EVENT_PROPERTY.FRESH_MS]) {
    assert.equal(
      productEventFromWire({
        name: PRODUCT_EVENT.RESUME_LOAD,
        at: AT,
        properties: { ...timed, [property]: 1_240 },
      }),
      undefined,
    );
  }
});

test("a steady stretch's load travels its held time by what came before it, on rungs, and nothing else", () => {
  const steady = {
    [PRODUCT_EVENT_PROPERTY.ELAPSED_SECONDS]: 600,
    [PRODUCT_EVENT_PROPERTY.LONG_TASKS]: 30,
    [PRODUCT_EVENT_PROPERTY.LONG_TASK_MS]: 5000,
    [PRODUCT_EVENT_PROPERTY.LONGEST_TASK_MS]: 1000,
    [PRODUCT_EVENT_PROPERTY.LONGEST_AFTER]: PRODUCT_TASK_AFTER.DELIVERY,
    [PRODUCT_EVENT_PROPERTY.TAP_TASK_MS]: 500,
    [PRODUCT_EVENT_PROPERTY.KEY_TASK_MS]: 0,
    [PRODUCT_EVENT_PROPERTY.DELIVERY_TASK_MS]: 2000,
    [PRODUCT_EVENT_PROPERTY.APP_BUILD]: "199",
  };

  const read = (properties: WireRecord) =>
    productEventFromWire({ name: PRODUCT_EVENT.STEADY_LOAD, at: AT, properties });

  assert.deepEqual(read({ ...steady, words: "Ship it" }), {
    name: PRODUCT_EVENT.STEADY_LOAD,
    at: AT,
    properties: steady,
  });
  assert.equal(
    read({ ...steady, [PRODUCT_EVENT_PROPERTY.LONGEST_AFTER]: "the Inbox thread" }),
    undefined,
  );
  assert.equal(read({ ...steady, [PRODUCT_EVENT_PROPERTY.DELIVERY_TASK_MS]: 2345 }), undefined);
});

test("a reply's wait to stand in its thread travels on a rung, with what it carried, never its words or the raw time", () => {
  assert.equal(productDrawnMilliseconds(640), 500);
  assert.equal(productDrawnMilliseconds(40), 0);
  assert.deepEqual(
    productEventFromWire({
      name: PRODUCT_EVENT.REPLY_DRAWN,
      at: AT,
      properties: {
        [PRODUCT_EVENT_PROPERTY.DRAWN_MS]: 500,
        [PRODUCT_EVENT_PROPERTY.REPLY_KIND]: PRODUCT_REPLY_KIND.PICTURES,
        words: "Here's the screenshot",
      },
    }),
    {
      name: PRODUCT_EVENT.REPLY_DRAWN,
      at: AT,
      properties: {
        [PRODUCT_EVENT_PROPERTY.DRAWN_MS]: 500,
        [PRODUCT_EVENT_PROPERTY.REPLY_KIND]: PRODUCT_REPLY_KIND.PICTURES,
      },
    },
  );
  assert.equal(
    productEventFromWire({
      name: PRODUCT_EVENT.REPLY_DRAWN,
      at: AT,
      properties: {
        [PRODUCT_EVENT_PROPERTY.DRAWN_MS]: 640,
        [PRODUCT_EVENT_PROPERTY.REPLY_KIND]: PRODUCT_REPLY_KIND.WORDS,
      },
    }),
    undefined,
  );
});

test("a reply's wait travels with its phase, where it was sent, and the build, and still without them from an earlier app", () => {
  const drawn = (changed: WireRecord = {}) => ({
    name: PRODUCT_EVENT.REPLY_DRAWN,
    at: AT,
    properties: {
      [PRODUCT_EVENT_PROPERTY.DRAWN_MS]: 200,
      [PRODUCT_EVENT_PROPERTY.REPLY_KIND]: PRODUCT_REPLY_KIND.WORDS,
      ...changed,
    },
  });

  assert.deepEqual(productEventFromWire(drawn()), drawn());

  for (const send_phase of ["optimistic", "ack", "reconciled"]) {
    for (const send_kind of ["thread_post", "inbox_answer", "agent_message"]) {
      const event = drawn({ send_phase, send_kind, app_build: "214" });
      assert.deepEqual(productEventFromWire(event), event);
      assert.deepEqual(
        productEventFromWire(
          drawn({ send_phase, send_kind, app_build: "214", text: "ship it", agent_name: "Ada" }),
        ),
        event,
      );
    }
  }

  for (const changed of [
    { send_phase: "ship it" },
    { send_kind: "Ada" },
    { app_build: "Ada's phone" },
  ]) {
    assert.equal(productEventFromWire(drawn(changed)), undefined);
  }
});

test("a send's result travels as its kind, outcome, and rung, never its words, ids, or error", () => {
  const sent = (changed: Readonly<Record<string, string | number>> = {}) => ({
    name: PRODUCT_EVENT.SEND_RESULT,
    at: AT,
    properties: {
      [PRODUCT_EVENT_PROPERTY.SEND_KIND]: PRODUCT_SEND_KIND.THREAD_POST,
      [PRODUCT_EVENT_PROPERTY.SEND_OUTCOME]: PRODUCT_SEND_OUTCOME.TIMEOUT,
      [PRODUCT_EVENT_PROPERTY.SEND_MS]: productLoadMilliseconds(10_412),
      ...changed,
    },
  });

  for (const kind of ["agent_message", "thread_post", "inbox_answer"]) {
    for (const outcome of ["ok", "network", "timeout", "refused", "offline_queued"]) {
      const event = sent({ send_kind: kind, send_outcome: outcome });
      assert.deepEqual(productEventFromWire(event), event);
    }
  }

  assert.equal(sent().properties.send_ms, 10_000);
  assert.deepEqual(
    productEventFromWire(sent({ text: "ship it", error: "ECONNRESET", agent_id: "4b1c6f0e" })),
    sent(),
  );

  for (const changed of [
    { send_kind: "ship it" },
    { send_outcome: "ECONNRESET at api.acme.com" },
    { send_ms: 10_412 },
  ]) {
    assert.equal(productEventFromWire(sent(changed)), undefined);
  }
});

test("a journey's end travels as its name, outcome, rung, and build, never its words or ids", () => {
  const ended = (changed: Readonly<Record<string, string | number>> = {}) => ({
    name: PRODUCT_EVENT.JOURNEY_END,
    at: AT,
    properties: {
      [PRODUCT_EVENT_PROPERTY.JOURNEY]: PRODUCT_JOURNEY.ITEM_READ,
      [PRODUCT_EVENT_PROPERTY.JOURNEY_OUTCOME]: PRODUCT_SEND_OUTCOME.OK,
      [PRODUCT_EVENT_PROPERTY.JOURNEY_MS]: productLoadMilliseconds(612),
      [PRODUCT_EVENT_PROPERTY.APP_BUILD]: "412",
      ...changed,
    },
  });

  for (const journey of ["item_read", "item_resolve", "task_create"]) {
    for (const outcome of ["ok", "network", "timeout", "refused", "offline_queued"]) {
      const event = ended({ journey, journey_outcome: outcome });
      assert.deepEqual(productEventFromWire(event), event);
    }
  }

  assert.deepEqual(productEventFromWire(ended({ title: "ship it", item_id: "4b1c6f0e" })), ended());

  for (const changed of [
    { journey: "ship it" },
    { journey_outcome: "ECONNRESET" },
    { journey_ms: 612 },
    { app_build: "Ada's phone" },
  ]) {
    assert.equal(productEventFromWire(ended(changed)), undefined);
  }
});

test("repeated taps travel as a rung and a route template, never the point touched or an id", () => {
  const repeated = (changed: Readonly<Record<string, string | number>> = {}) => ({
    name: PRODUCT_EVENT.TAP_REPEAT,
    at: AT,
    properties: {
      [PRODUCT_EVENT_PROPERTY.TAPS]: productLoadCount(4),
      [PRODUCT_EVENT_PROPERTY.SCREEN]: "/inbox/[id]",
      [PRODUCT_EVENT_PROPERTY.SURFACE]: PRODUCT_SURFACE.THREAD,
      [PRODUCT_EVENT_PROPERTY.CONTROL]: PRODUCT_CONTROL.ROW,
      ...changed,
    },
  });

  assert.equal(repeated().properties.taps, 3);
  assert.deepEqual(productEventFromWire(repeated({ x: 120, y: 340, label: "Ada" })), repeated());

  for (const changed of [
    { taps: 4 },
    { screen: "/inbox/4b1c6f0e-2f0a-4c1e-9d1a-0c2b9e1f7a3d" },
    { control: "ship it" },
  ]) {
    assert.equal(productEventFromWire(repeated(changed)), undefined);
  }
});

test("a stretch of keys travels its lag on rungs, never the raw time or what was typed", () => {
  assert.equal(productLagMilliseconds(3), 0);
  assert.equal(productLagMilliseconds(37), 33);
  assert.equal(productLagMilliseconds(640), 600);
  assert.equal(productLagMilliseconds(42_000), 10_000);
  assert.deepEqual(
    productEventFromWire({
      name: PRODUCT_EVENT.KEY_LAG,
      at: AT,
      properties: {
        [PRODUCT_EVENT_PROPERTY.KEYS]: 10,
        [PRODUCT_EVENT_PROPERTY.LAG_MS]: 33,
        [PRODUCT_EVENT_PROPERTY.LONGEST_LAG_MS]: 150,
        [PRODUCT_EVENT_PROPERTY.KEY_SURFACE]: PRODUCT_KEY_SURFACE.THREAD_REPLY,
        [PRODUCT_EVENT_PROPERTY.APP_BUILD]: "108",
        [PRODUCT_EVENT_PROPERTY.OTA_UPDATE_ID]: "4b1c6f0e-2f0a-4c1e-9d1a-0c2b9e1f7a3d",
        [PRODUCT_EVENT_PROPERTY.UPTIME_SECONDS]: 7200,
        words: "ship it",
      },
    }),
    {
      name: PRODUCT_EVENT.KEY_LAG,
      at: AT,
      properties: {
        [PRODUCT_EVENT_PROPERTY.KEYS]: 10,
        [PRODUCT_EVENT_PROPERTY.LAG_MS]: 33,
        [PRODUCT_EVENT_PROPERTY.LONGEST_LAG_MS]: 150,
        [PRODUCT_EVENT_PROPERTY.KEY_SURFACE]: PRODUCT_KEY_SURFACE.THREAD_REPLY,
        [PRODUCT_EVENT_PROPERTY.APP_BUILD]: "108",
        [PRODUCT_EVENT_PROPERTY.OTA_UPDATE_ID]: "4b1c6f0e-2f0a-4c1e-9d1a-0c2b9e1f7a3d",
        [PRODUCT_EVENT_PROPERTY.UPTIME_SECONDS]: 7200,
      },
    },
  );
  assert.equal(
    productEventFromWire({
      name: PRODUCT_EVENT.KEY_LAG,
      at: AT,
      properties: {
        [PRODUCT_EVENT_PROPERTY.KEYS]: 10,
        [PRODUCT_EVENT_PROPERTY.LAG_MS]: 37,
        [PRODUCT_EVENT_PROPERTY.LONGEST_LAG_MS]: 150,
      },
    }),
    undefined,
  );
});

test("a scroll's hitches travel on rungs with the list's fixed name, never what it held", () => {
  assert.equal(productHitchRate(0.4), 0);
  assert.equal(productHitchRate(12), 10);
  assert.equal(productSlowFramePercent(7), 5);
  assert.equal(productFrameCount(700), 600);

  const scroll = (added: Readonly<Record<string, string | number>>) => ({
    name: PRODUCT_EVENT.SCROLL_HITCH,
    at: AT,
    properties: {
      [PRODUCT_EVENT_PROPERTY.SCROLL_LIST]: PRODUCT_SCROLL_LIST.FEED,
      [PRODUCT_EVENT_PROPERTY.HITCH_MS_PER_SECOND]: 10,
      [PRODUCT_EVENT_PROPERTY.SLOW_FRAME_PERCENT]: 5,
      [PRODUCT_EVENT_PROPERTY.LONGEST_HITCH_MS]: 33,
      [PRODUCT_EVENT_PROPERTY.FRAMES]: 600,
      [PRODUCT_EVENT_PROPERTY.SCROLL_MS]: 5000,
      ...added,
    },
  });

  assert.deepEqual(productEventFromWire(scroll({ title: "Secret plan" })), scroll({}));
  assert.equal(
    productEventFromWire(scroll({ [PRODUCT_EVENT_PROPERTY.SCROLL_LIST]: "Secret plan" })),
    undefined,
  );
  assert.equal(
    productEventFromWire(scroll({ [PRODUCT_EVENT_PROPERTY.HITCH_MS_PER_SECOND]: 12 })),
    undefined,
  );
});

test("a tap's lag may add the update it ran and its time since launch on a rung, each read strictly", () => {
  assert.equal(productUptimeSeconds(59_000), 0);
  assert.equal(productUptimeSeconds(3 * 60 * 60 * 1000), 7200);
  assert.equal(productUptimeSeconds(72 * 60 * 60 * 1000), 86_400);

  const tap = (added: Readonly<Record<string, string | number>>) => ({
    name: PRODUCT_EVENT.TAP_LAG,
    at: AT,
    properties: { [PRODUCT_EVENT_PROPERTY.LAG_MS]: 600, ...added },
  });

  const known = tap({
    [PRODUCT_EVENT_PROPERTY.OTA_UPDATE_ID]: "4b1c6f0e-2f0a-4c1e-9d1a-0c2b9e1f7a3d",
    [PRODUCT_EVENT_PROPERTY.UPTIME_SECONDS]: 7200,
  });

  assert.deepEqual(productEventFromWire(known), known);
  assert.deepEqual(productEventFromWire(tap({})), tap({}));
  assert.equal(
    productEventFromWire(tap({ [PRODUCT_EVENT_PROPERTY.OTA_UPDATE_ID]: "ship it" })),
    undefined,
  );
  assert.equal(
    productEventFromWire(tap({ [PRODUCT_EVENT_PROPERTY.UPTIME_SECONDS]: 10_800 })),
    undefined,
  );
});

test("a tap's lag, its paint, and a menu say where by route template and control, never an id or words", () => {
  const where = {
    [PRODUCT_EVENT_PROPERTY.SCREEN]: "/agents/[id]/thread/[root]",
    [PRODUCT_EVENT_PROPERTY.SURFACE]: PRODUCT_SURFACE.THREAD,
    [PRODUCT_EVENT_PROPERTY.CONTROL]: PRODUCT_CONTROL.ROW,
  };

  const events = [
    { name: PRODUCT_EVENT.TAP_LAG, properties: { [PRODUCT_EVENT_PROPERTY.LAG_MS]: 16 } },
    { name: PRODUCT_EVENT.TAP_PAINT, properties: { [PRODUCT_EVENT_PROPERTY.PAINT_MS]: 50 } },
    { name: PRODUCT_EVENT.MENU_SHOWN, properties: { [PRODUCT_EVENT_PROPERTY.MENU_MS]: 300 } },
  ];

  for (const { name, properties } of events) {
    const tagged = (added: Readonly<Record<string, string>>) => ({
      name,
      at: AT,
      properties: { ...properties, ...where, ...added },
    });

    assert.deepEqual(productEventFromWire(tagged({})), tagged({}));

    for (const screen of ["/agents/4b1c6f0e-2f0a", "/tasks/Ship it", "tasks"]) {
      assert.equal(productScreen(screen), undefined);
      assert.equal(
        productEventFromWire(tagged({ [PRODUCT_EVENT_PROPERTY.SCREEN]: screen })),
        undefined,
      );
    }

    assert.equal(
      productEventFromWire(tagged({ [PRODUCT_EVENT_PROPERTY.CONTROL]: "Send to Ada" })),
      undefined,
    );
  }

  assert.equal(productScreen("/"), "/");
});

test("a keyboard's open travels its wait on a rung with its composer and route template, never the raw time or an id", () => {
  const known = {
    [PRODUCT_EVENT_PROPERTY.KEYBOARD_MS]: 300,
    [PRODUCT_EVENT_PROPERTY.KEY_SURFACE]: PRODUCT_KEY_SURFACE.AGENT,
    [PRODUCT_EVENT_PROPERTY.SCREEN]: "/agents/[id]",
    [PRODUCT_EVENT_PROPERTY.SURFACE]: PRODUCT_SURFACE.AGENT,
    [PRODUCT_EVENT_PROPERTY.APP_BUILD]: "108",
    [PRODUCT_EVENT_PROPERTY.OTA_UPDATE_ID]: "4b1c6f0e-2f0a-4c1e-9d1a-0c2b9e1f7a3d",
    [PRODUCT_EVENT_PROPERTY.UPTIME_SECONDS]: 7200,
  };

  const opened = (properties: Readonly<Record<string, string | number>>) => ({
    name: PRODUCT_EVENT.KEYBOARD_SHOWN,
    at: AT,
    properties,
  });

  const least = opened({ [PRODUCT_EVENT_PROPERTY.KEYBOARD_MS]: 300 });

  assert.deepEqual(productEventFromWire(opened({ ...known, words: "ship it" })), opened(known));
  assert.deepEqual(productEventFromWire(least), least);

  for (const changed of [
    { [PRODUCT_EVENT_PROPERTY.KEYBOARD_MS]: 312 },
    { [PRODUCT_EVENT_PROPERTY.KEY_SURFACE]: "Reply to Ada" },
    { [PRODUCT_EVENT_PROPERTY.SCREEN]: "/agents/4b1c6f0e-2f0a" },
  ]) {
    assert.equal(productEventFromWire(opened({ ...known, ...changed })), undefined);
  }
});

test("a page's open travels its waits on rungs with its kind and order, never which page or the raw time", () => {
  assert.equal(productOpenMilliseconds(340), 300);
  assert.equal(productOpenMilliseconds(830), 800);
  assert.equal(productOpenMilliseconds(1832), 1750);
  assert.equal(productOpenMilliseconds(40), 0);
  assert.equal(productOpenMilliseconds(9000), 5000);
  assert.deepEqual(
    productEventFromWire({
      name: PRODUCT_EVENT.OPEN_DRAWN,
      at: AT,
      properties: {
        [PRODUCT_EVENT_PROPERTY.SURFACE]: PRODUCT_SURFACE.THREAD,
        [PRODUCT_EVENT_PROPERTY.START_MS]: 800,
        [PRODUCT_EVENT_PROPERTY.STAND_MS]: 1250,
        [PRODUCT_EVENT_PROPERTY.OPEN_ORDER]: PRODUCT_OPEN_ORDER.FIRST,
        [PRODUCT_EVENT_PROPERTY.APP_BUILD]: "76",
        [PRODUCT_EVENT_PROPERTY.BUSY_MS]: 400,
        [PRODUCT_EVENT_PROPERTY.PAGE_DATA]: PRODUCT_PAGE_DATA.HELD,
        [PRODUCT_EVENT_PROPERTY.TRANSCRIPT]: PRODUCT_PAGE_DATA.READ,
        [PRODUCT_EVENT_PROPERTY.CHAT_MESSAGES]: 30,
        [PRODUCT_EVENT_PROPERTY.TRANSCRIPT_MESSAGES]: 100,
        [PRODUCT_EVENT_PROPERTY.TAP_MS]: 1500,
        [PRODUCT_EVENT_PROPERTY.PRESSES]: 1,
        threadId: "4b1c6f0e-2f0a-4c1e-9d1a-0c2b9e1f7a3d",
      },
    }),
    {
      name: PRODUCT_EVENT.OPEN_DRAWN,
      at: AT,
      properties: {
        [PRODUCT_EVENT_PROPERTY.SURFACE]: PRODUCT_SURFACE.THREAD,
        [PRODUCT_EVENT_PROPERTY.START_MS]: 800,
        [PRODUCT_EVENT_PROPERTY.STAND_MS]: 1250,
        [PRODUCT_EVENT_PROPERTY.OPEN_ORDER]: PRODUCT_OPEN_ORDER.FIRST,
        [PRODUCT_EVENT_PROPERTY.APP_BUILD]: "76",
        [PRODUCT_EVENT_PROPERTY.BUSY_MS]: 400,
        [PRODUCT_EVENT_PROPERTY.PAGE_DATA]: PRODUCT_PAGE_DATA.HELD,
        [PRODUCT_EVENT_PROPERTY.TRANSCRIPT]: PRODUCT_PAGE_DATA.READ,
        [PRODUCT_EVENT_PROPERTY.CHAT_MESSAGES]: 30,
        [PRODUCT_EVENT_PROPERTY.TRANSCRIPT_MESSAGES]: 100,
        [PRODUCT_EVENT_PROPERTY.TAP_MS]: 1500,
        [PRODUCT_EVENT_PROPERTY.PRESSES]: 1,
      },
    },
  );
  assert.equal(
    productEventFromWire({
      name: PRODUCT_EVENT.OPEN_DRAWN,
      at: AT,
      properties: {
        [PRODUCT_EVENT_PROPERTY.SURFACE]: PRODUCT_SURFACE.TASK,
        [PRODUCT_EVENT_PROPERTY.START_MS]: 212,
        [PRODUCT_EVENT_PROPERTY.STAND_MS]: 800,
        [PRODUCT_EVENT_PROPERTY.OPEN_ORDER]: PRODUCT_OPEN_ORDER.LATER,
      },
    }),
    undefined,
  );
  assert.deepEqual(
    productEventFromWire({
      name: PRODUCT_EVENT.PULL_REQUEST_DRAWN,
      at: AT,
      properties: {
        [PRODUCT_EVENT_PROPERTY.HEADING_FROM]: PRODUCT_HEADING_FROM.ROW,
        [PRODUCT_EVENT_PROPERTY.PULL_REQUEST_MS]: 4000,
        [PRODUCT_EVENT_PROPERTY.CONVERSATION_MS]: 2500,
        number: 128,
      },
    }),
    {
      name: PRODUCT_EVENT.PULL_REQUEST_DRAWN,
      at: AT,
      properties: {
        [PRODUCT_EVENT_PROPERTY.HEADING_FROM]: PRODUCT_HEADING_FROM.ROW,
        [PRODUCT_EVENT_PROPERTY.PULL_REQUEST_MS]: 4000,
        [PRODUCT_EVENT_PROPERTY.CONVERSATION_MS]: 2500,
      },
    },
  );
  assert.equal(
    productEventFromWire({
      name: PRODUCT_EVENT.PULL_REQUEST_DRAWN,
      at: AT,
      properties: { [PRODUCT_EVENT_PROPERTY.CHECKS_MS]: 3000 },
    }),
    undefined,
  );
  assert.deepEqual(
    productEventFromWire({
      name: PRODUCT_EVENT.TAB_DRAWN,
      at: AT,
      properties: {
        [PRODUCT_EVENT_PROPERTY.SURFACE]: PRODUCT_SURFACE.TASKS,
        [PRODUCT_EVENT_PROPERTY.BUSY_MS]: 500,
        [PRODUCT_EVENT_PROPERTY.START_MS]: 600,
        [PRODUCT_EVENT_PROPERTY.STAND_MS]: 1250,
        [PRODUCT_EVENT_PROPERTY.APP_BUILD]: "80",
        workspaceId: "4b1c6f0e-2f0a-4c1e-9d1a-0c2b9e1f7a3d",
      },
    }),
    {
      name: PRODUCT_EVENT.TAB_DRAWN,
      at: AT,
      properties: {
        [PRODUCT_EVENT_PROPERTY.SURFACE]: PRODUCT_SURFACE.TASKS,
        [PRODUCT_EVENT_PROPERTY.BUSY_MS]: 500,
        [PRODUCT_EVENT_PROPERTY.START_MS]: 600,
        [PRODUCT_EVENT_PROPERTY.STAND_MS]: 1250,
        [PRODUCT_EVENT_PROPERTY.APP_BUILD]: "80",
      },
    },
  );

  for (const order of Object.values(PRODUCT_OPEN_ORDER)) {
    const event = {
      name: PRODUCT_EVENT.TAB_DRAWN,
      at: AT,
      properties: {
        [PRODUCT_EVENT_PROPERTY.SURFACE]: PRODUCT_SURFACE.HOME,
        [PRODUCT_EVENT_PROPERTY.BUSY_MS]: 0,
        [PRODUCT_EVENT_PROPERTY.START_MS]: 100,
        [PRODUCT_EVENT_PROPERTY.STAND_MS]: 200,
        [PRODUCT_EVENT_PROPERTY.OPEN_ORDER]: order,
      },
    };

    assert.deepEqual(productEventFromWire(event), event);
  }

  assert.deepEqual(
    productEventFromWire({
      name: PRODUCT_EVENT.NAVIGATION_PUSH_DROPPED,
      at: AT,
      properties: {
        [PRODUCT_EVENT_PROPERTY.SURFACE]: PRODUCT_SURFACE.TASK,
        [PRODUCT_EVENT_PROPERTY.APP_BUILD]: "80",
        id: "4b1c6f0e-2f0a-4c1e-9d1a-0c2b9e1f7a3d",
        route: "/tasks/4b1c6f0e-2f0a-4c1e-9d1a-0c2b9e1f7a3d",
      },
    }),
    {
      name: PRODUCT_EVENT.NAVIGATION_PUSH_DROPPED,
      at: AT,
      properties: {
        [PRODUCT_EVENT_PROPERTY.SURFACE]: PRODUCT_SURFACE.TASK,
        [PRODUCT_EVENT_PROPERTY.APP_BUILD]: "80",
      },
    },
  );
  assert.equal(
    productEventFromWire({
      name: PRODUCT_EVENT.NAVIGATION_PUSH_DROPPED,
      at: AT,
      properties: { [PRODUCT_EVENT_PROPERTY.SURFACE]: "tasks/[id]" },
    }),
    undefined,
  );
  assert.deepEqual(
    productEventFromWire({
      name: PRODUCT_EVENT.PAGE_SHOWN,
      at: AT,
      properties: {
        [PRODUCT_EVENT_PROPERTY.READ_MS]: 300,
        [PRODUCT_EVENT_PROPERTY.SHOWN_MS]: 1750,
        [PRODUCT_EVENT_PROPERTY.PAGE_VERSION]: PRODUCT_PAGE_VERSION.NEWEST,
        [PRODUCT_EVENT_PROPERTY.OPEN_ORDER]: PRODUCT_OPEN_ORDER.FIRST,
        pageId: "4b1c6f0e-2f0a-4c1e-9d1a-0c2b9e1f7a3d",
      },
    }),
    {
      name: PRODUCT_EVENT.PAGE_SHOWN,
      at: AT,
      properties: {
        [PRODUCT_EVENT_PROPERTY.READ_MS]: 300,
        [PRODUCT_EVENT_PROPERTY.SHOWN_MS]: 1750,
        [PRODUCT_EVENT_PROPERTY.PAGE_VERSION]: PRODUCT_PAGE_VERSION.NEWEST,
        [PRODUCT_EVENT_PROPERTY.OPEN_ORDER]: PRODUCT_OPEN_ORDER.FIRST,
      },
    },
  );
  assert.deepEqual(
    productEventFromWire({
      name: PRODUCT_EVENT.PICTURE_SHOWN,
      at: AT,
      properties: {
        [PRODUCT_EVENT_PROPERTY.READ_MS]: 900,
        [PRODUCT_EVENT_PROPERTY.PICTURE_FROM]: PRODUCT_PICTURE_FROM.READ,
        [PRODUCT_EVENT_PROPERTY.PICTURE_KIND]: PRODUCT_PICTURE_KIND.AGENT,
        [PRODUCT_EVENT_PROPERTY.PICTURE_CACHE]: PRODUCT_PICTURE_CACHE.MEMORY,
        [PRODUCT_EVENT_PROPERTY.PICTURE_BYTES]: PRODUCT_PICTURE_BYTES.UNDER_3M,
        [PRODUCT_EVENT_PROPERTY.SOURCE_MS]: 300,
        [PRODUCT_EVENT_PROPERTY.DISPLAY_MS]: 1250,
        pictureId: "9a0d2c1e-6f3b-4e8a-b2d4-1c7e5f9a3b6d",
      },
    }),
    {
      name: PRODUCT_EVENT.PICTURE_SHOWN,
      at: AT,
      properties: {
        [PRODUCT_EVENT_PROPERTY.READ_MS]: 900,
        [PRODUCT_EVENT_PROPERTY.PICTURE_FROM]: PRODUCT_PICTURE_FROM.READ,
        [PRODUCT_EVENT_PROPERTY.PICTURE_KIND]: PRODUCT_PICTURE_KIND.AGENT,
        [PRODUCT_EVENT_PROPERTY.PICTURE_CACHE]: PRODUCT_PICTURE_CACHE.MEMORY,
        [PRODUCT_EVENT_PROPERTY.PICTURE_BYTES]: PRODUCT_PICTURE_BYTES.UNDER_3M,
        [PRODUCT_EVENT_PROPERTY.SOURCE_MS]: 300,
        [PRODUCT_EVENT_PROPERTY.DISPLAY_MS]: 1250,
      },
    },
  );
});

test("a batch's build is read as strictly as an event's, and is never a reason to refuse the batch", () => {
  assert.deepEqual(
    productEventBuildFromWire({
      events: [],
      build: { app_version: "0.18.0", packaged: true, email: "me@app.test" },
    }),
    { app_version: "0.18.0", packaged: true },
  );
  assert.deepEqual(
    productEventBuildFromWire({
      events: [],
      build: { app_version: "/Users/me/luke", packaged: true },
    }),
    {},
  );

  for (const app_version of ["v0.18.0", "0.018.0"]) {
    assert.deepEqual(
      productEventBuildFromWire({ events: [], build: { app_version, packaged: true } }),
      {},
    );
  }

  assert.deepEqual(
    productEventBuildFromWire({ events: [], build: { app_version: "0.18.0", packaged: "yes" } }),
    {},
  );
  assert.deepEqual(productEventBuildFromWire({ events: [] }), {});

  const machine = { os: "darwin", os_arch: "arm64" };
  assert.deepEqual(productEventBuildFromWire({ events: [], build: machine }), machine);

  for (const open of [{ os: "Ada's Mac" }, { os_arch: "ada-laptop" }]) {
    assert.deepEqual(productEventBuildFromWire({ events: [], build: open }), {});
  }
});

test("a machine is named by its OS and architecture only where both are on the closed lists", () => {
  assert.deepEqual(productEventMachineOf("darwin", "arm64"), { os: "darwin", os_arch: "arm64" });
  assert.deepEqual(productEventMachineOf("linux", "x64"), { os: "linux", os_arch: "x64" });
  assert.equal(productEventMachineOf("win32", "x64"), undefined);
  assert.equal(productEventMachineOf("darwin", "ppc64"), undefined);
});

test("a standing chip's wait to draw its change travels on a rung, with which chip it was, never the value it took", () => {
  assert.deepEqual(
    productEventFromWire({
      name: PRODUCT_EVENT.STANDING_DRAWN,
      at: AT,
      properties: {
        [PRODUCT_EVENT_PROPERTY.DRAWN_MS]: 200,
        [PRODUCT_EVENT_PROPERTY.STANDING_FIELD]: PRODUCT_STANDING_FIELD.PRIORITY,
        priority: "high",
      },
    }),
    {
      name: PRODUCT_EVENT.STANDING_DRAWN,
      at: AT,
      properties: {
        [PRODUCT_EVENT_PROPERTY.DRAWN_MS]: 200,
        [PRODUCT_EVENT_PROPERTY.STANDING_FIELD]: PRODUCT_STANDING_FIELD.PRIORITY,
      },
    },
  );
  assert.equal(
    productEventFromWire({
      name: PRODUCT_EVENT.STANDING_DRAWN,
      at: AT,
      properties: {
        [PRODUCT_EVENT_PROPERTY.DRAWN_MS]: 200,
        [PRODUCT_EVENT_PROPERTY.STANDING_FIELD]: "high",
      },
    }),
    undefined,
  );
});

test("a command palette pick carries only closed-set kind, filter, and had_query, never query text, titles, or IDs", () => {
  const pick = {
    [PRODUCT_EVENT_PROPERTY.PALETTE_KIND]: PRODUCT_PALETTE_KIND.AGENTS,
    [PRODUCT_EVENT_PROPERTY.PALETTE_FILTER]: PRODUCT_PALETTE_FILTER.ALL,
    [PRODUCT_EVENT_PROPERTY.HAD_QUERY]: true,
  };

  expect(
    productEventFromWire({
      name: PRODUCT_EVENT.COMMAND_PALETTE_PICK,
      at: AT,
      properties: {
        ...pick,
        query: "secret search",
        title: "Secret task",
        id: "7b0f5f3e-2c1d-4c7a-9a55-5e3b6f1d2a10",
      },
    }),
  ).toEqual({
    name: PRODUCT_EVENT.COMMAND_PALETTE_PICK,
    at: AT,
    properties: pick,
  });

  expect(
    productEventFromWire({
      name: PRODUCT_EVENT.COMMAND_PALETTE_PICK,
      at: AT,
      properties: {
        ...pick,
        [PRODUCT_EVENT_PROPERTY.PALETTE_KIND]: "arbitrary prose",
      },
    }),
  ).toBeUndefined();

  expect(
    productEventFromWire({
      name: PRODUCT_EVENT.COMMAND_PALETTE_PICK,
      at: AT,
      properties: {
        ...pick,
        [PRODUCT_EVENT_PROPERTY.HAD_QUERY]: "yes",
      },
    }),
  ).toBeUndefined();
});

test("a mention picker pick carries only closed-set kind, source, and had_query, never query text, labels, or IDs", () => {
  const pick = {
    [PRODUCT_EVENT_PROPERTY.MENTION_KIND]: productMentionKind("pull-request"),
    [PRODUCT_EVENT_PROPERTY.MENTION_SOURCE]: PRODUCT_MENTION_SOURCE.SUGGESTED,
    [PRODUCT_EVENT_PROPERTY.HAD_QUERY]: false,
  };

  expect(pick[PRODUCT_EVENT_PROPERTY.MENTION_KIND]).toBe(PRODUCT_MENTION_KIND.PULL_REQUEST);

  expect(
    productEventFromWire({
      name: PRODUCT_EVENT.MENTION_PICKER_PICK,
      at: AT,
      properties: {
        ...pick,
        query: "secret query",
        label: "Secret agent",
        id: "7b0f5f3e-2c1d-4c7a-9a55-5e3b6f1d2a10",
      },
    }),
  ).toEqual({
    name: PRODUCT_EVENT.MENTION_PICKER_PICK,
    at: AT,
    properties: pick,
  });

  expect(
    productEventFromWire({
      name: PRODUCT_EVENT.MENTION_PICKER_PICK,
      at: AT,
      properties: {
        ...pick,
        [PRODUCT_EVENT_PROPERTY.MENTION_KIND]: "arbitrary prose",
      },
    }),
  ).toBeUndefined();

  expect(
    productEventFromWire({
      name: PRODUCT_EVENT.MENTION_PICKER_PICK,
      at: AT,
      properties: {
        ...pick,
        [PRODUCT_EVENT_PROPERTY.MENTION_SOURCE]: "arbitrary prose",
      },
    }),
  ).toBeUndefined();
});

test("an attachment's events travel as enums and rungs, never a name, address, or token", () => {
  const leaks = {
    name: "passport.jpg",
    uri: "file:///private/var/mobile/ImageManipulator/1.jpg",
    upload: "https://storage.example.com/up?X-Amz-Signature=s3cr3t",
  };

  const build = { [PRODUCT_EVENT_PROPERTY.APP_BUILD]: "412" };

  const events = [
    {
      name: PRODUCT_EVENT.ATTACHMENT_COMPRESS,
      properties: {
        compress_outcome: PRODUCT_COMPRESS_OUTCOME.DONE,
        compress_ms: productDrawnMilliseconds(640),
        size_bucket: productAttachmentSize(2_000_000),
        ...build,
      },
    },
    {
      name: PRODUCT_EVENT.ATTACHMENT_UPLOAD,
      properties: {
        upload_outcome: PRODUCT_SEND_OUTCOME.NETWORK,
        upload_ms: productLoadMilliseconds(10_412),
        size_bucket: productAttachmentSize(8_000_000),
        retry_count: productSessionCountBucket(1),
        kind: PRODUCT_ATTACHMENT_KIND.IMAGE,
        ...build,
      },
    },
    ...Object.values(ATTACHMENT_REFUSAL_REASON).map((reason) => ({
      name: PRODUCT_EVENT.ATTACHMENT_REFUSE,
      properties: { refusal_reason: reason, ...build },
    })),
  ];

  for (const { name, properties } of events) {
    const event = { name, at: AT, properties };
    assert.deepEqual(productEventFromWire(event), event);
    assert.deepEqual(
      productEventFromWire({ name, at: AT, properties: { ...properties, ...leaks } }),
      event,
    );

    for (const property of Object.keys(properties)) {
      const leaking = { ...properties, [property]: leaks.name };
      assert.equal(productEventFromWire({ name, at: AT, properties: leaking }), undefined);
    }
  }
});

test("a notification's open travels as enums and a rung, and an older build's still reads", () => {
  const leaks = {
    title: "Ship the payroll fix?",
    userText: "Yes, ship it",
    itemId: "4b1c6f0e-2f0a-4c1e-9d1a-0c2b9e1f7a3d",
    route: "/agents/4b1c6f0e/thread/9e1f",
  };

  const older = { [PRODUCT_EVENT_PROPERTY.PUSH_KIND]: PRODUCT_PUSH_KIND.ASK };

  const opens = [
    older,
    ...Object.values(PRODUCT_PUSH_LAUNCH).flatMap((launch) =>
      Object.values(PRODUCT_PUSH_ACTION).map((action) => ({
        ...older,
        [PRODUCT_EVENT_PROPERTY.PUSH_LAUNCH]: launch,
        [PRODUCT_EVENT_PROPERTY.PUSH_ACTION]: action,
        [PRODUCT_EVENT_PROPERTY.PUSH_READY_MS]: productOpenMilliseconds(1_340),
        [PRODUCT_EVENT_PROPERTY.APP_BUILD]: "412",
      })),
    ),
  ];

  for (const properties of opens) {
    const event = { name: PRODUCT_EVENT.PUSH_OPEN, at: AT, properties };
    assert.deepEqual(productEventFromWire(event), event);
    assert.deepEqual(
      productEventFromWire({ ...event, properties: { ...properties, ...leaks } }),
      event,
    );

    for (const property of Object.keys(properties)) {
      const leaking = { ...properties, [property]: leaks.title };
      assert.equal(productEventFromWire({ ...event, properties: leaking }), undefined);
    }
  }

  const raw = { ...older, [PRODUCT_EVENT_PROPERTY.PUSH_READY_MS]: 1_340 };
  assert.equal(
    productEventFromWire({ name: PRODUCT_EVENT.PUSH_OPEN, at: AT, properties: raw }),
    undefined,
  );
});

test("a screen's transition travels as enums, a rung, and a route template, never an id, title, or address", () => {
  const ended = {
    name: PRODUCT_EVENT.SCREEN_TRANSITION,
    at: AT,
    properties: {
      [PRODUCT_EVENT_PROPERTY.TRANSITION_KIND]: PRODUCT_TRANSITION_KIND.BACK,
      [PRODUCT_EVENT_PROPERTY.TRANSITION_OUTCOME]: PRODUCT_TRANSITION_OUTCOME.CANCELED,
      [PRODUCT_EVENT_PROPERTY.TRANSITION_MS]: 400,
      [PRODUCT_EVENT_PROPERTY.SCREEN]: "/agents/[id]/thread/[root]",
      [PRODUCT_EVENT_PROPERTY.SURFACE]: PRODUCT_SURFACE.THREAD,
      [PRODUCT_EVENT_PROPERTY.APP_BUILD]: "412",
    },
  };

  const leaks = {
    title: "Ship the payroll fix?",
    agentId: "4b1c6f0e-2f0a-4c1e-9d1a-0c2b9e1f7a3d",
    params: { message: "Yes, ship it" },
  };

  assert.deepEqual(productEventFromWire(ended), ended);
  assert.deepEqual(
    productEventFromWire({ ...ended, properties: { ...ended.properties, ...leaks } }),
    ended,
  );

  for (const refused of [
    { [PRODUCT_EVENT_PROPERTY.TRANSITION_KIND]: leaks.title },
    { [PRODUCT_EVENT_PROPERTY.TRANSITION_OUTCOME]: leaks.title },
    { [PRODUCT_EVENT_PROPERTY.TRANSITION_MS]: 412 },
    { [PRODUCT_EVENT_PROPERTY.SCREEN]: `/agents/${leaks.agentId}` },
    { [PRODUCT_EVENT_PROPERTY.SCREEN]: "/agents/[id]?message=secret" },
  ]) {
    assert.equal(
      productEventFromWire({ ...ended, properties: { ...ended.properties, ...refused } }),
      undefined,
    );
  }
});

test("the notification service's runs travel as counts on rungs, never a raw count or what a push said", () => {
  const ran = {
    name: PRODUCT_EVENT.PUSH_SERVICE_RUN,
    at: AT,
    properties: {
      [PRODUCT_EVENT_PROPERTY.PUSHES_RECEIVED]: 30,
      [PRODUCT_EVENT_PROPERTY.PUSHES_EXPIRED]: 1,
      [PRODUCT_EVENT_PROPERTY.APP_BUILD]: "412",
    },
  };

  const leaks = { title: "Ship the payroll fix?", itemId: "4b1c6f0e-2f0a-4c1e-9d1a-0c2b9e1f7a3d" };

  assert.deepEqual(
    productEventFromWire({ ...ran, properties: { ...ran.properties, ...leaks } }),
    ran,
  );

  for (const refused of [
    { [PRODUCT_EVENT_PROPERTY.PUSHES_RECEIVED]: 31 },
    { [PRODUCT_EVENT_PROPERTY.PUSHES_EXPIRED]: leaks.title },
  ]) {
    assert.equal(
      productEventFromWire({ ...ran, properties: { ...ran.properties, ...refused } }),
      undefined,
    );
  }
});
