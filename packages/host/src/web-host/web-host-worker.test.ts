import assert from "node:assert/strict";
import { createORPCClient } from "@orpc/client";
import { RPCLink } from "@orpc/client/message-port";
import { ACCOUNT_PROVIDER, ACCOUNT_STATUS, type AccountSnapshot } from "@repo/credentials/snapshot";
import { HOSTED_SERVICE_PATH } from "@repo/features";
import { LIVE_POLL, LIVE_POLL_URL } from "@repo/features/live-wire";
import { TASK_LIST_READ } from "@repo/features/task-list-live";
import { NOTIFICATIONS_STATUS } from "@repo/settings/settings-controls";
import { ACTION_RESULT_STATUS, HTTP_METHOD } from "@repo/wire";
import { HTTP_STATUS, jsonResponse } from "@repo/wire/testing";
import { expose, type Remote, transfer, wrap } from "comlink";
import { Schema } from "effect";
import { afterEach, describe, it, vi } from "vitest";
import type { AppStateDelivery } from "../app-state.js";
import { followAppStateOver } from "../app-state-reads.js";
import {
  ACCOUNT_ACT_KIND,
  type ActPortClient,
  PUSH,
  SETTINGS_ACT_KIND,
  TASKS_ACT_KIND,
} from "../contract/index.js";
import { planListRow } from "../testing/task-list-rows.js";
import { FILES_KEY, memoryStorage } from "../web-store/index.js";
import {
  type HostPage,
  type HostWorker,
  type HostWorkerTold,
  hostItemsIn,
  putItem,
  runWebHostWorker,
  type WorkerFailure,
  type WorkerTells,
} from "./index.js";

let launches = 0;

const SESSION = "/api/auth/get-session";

const SIGN_OUT = "/api/auth/sign-out";

const TASK = "7b0f5f3e-2c1d-4c7a-9a55-5e3b6f1d2a10";

type Session = "ada" | "bob" | undefined;

const sessionBody = (id: Session) =>
  id === undefined
    ? null
    : {
        session: {},
        user: { id, email: `${id}@example.com`, lastLoginMethod: ACCOUNT_PROVIDER.GITHUB },
      };

const accountOf = (id: "ada" | "bob"): AccountSnapshot => ({
  status: ACCOUNT_STATUS.SIGNED_IN,
  id,
  email: `${id}@example.com`,
  provider: ACCOUNT_PROVIDER.GITHUB,
});

const taskListOf = (name: string) =>
  Schema.encodeUnknownSync(TASK_LIST_READ.answer)({
    url: LIVE_POLL_URL,
    queries: Object.fromEntries(
      Object.keys(TASK_LIST_READ.parts).map((part) => [
        part,
        {
          capability: LIVE_POLL_URL,
          queryFingerprint: part,
          expiresAt: 4_000_000_000_000,
          digest: `${part}-1`,
          rows: part === "tasks" ? [planListRow(TASK, name)] : [],
          sync: { next: "1" },
          snapshot: "1:1:",
        },
      ]),
    ),
    taskWorkspaces: ["workspace-personal"],
  });

interface Asked {
  readonly method: string;
  readonly pathname: string;
  readonly headers: Headers;
}

const closing: MessagePort[] = [];

const reading: (() => Promise<void>)[] = [];

afterEach(async () => {
  await Promise.all(reading.splice(0).map((stop) => stop()));

  for (const port of closing.splice(0)) port.close();
  vi.unstubAllGlobals();
});

function channel(): MessageChannel {
  const made = new MessageChannel();
  closing.push(made.port1, made.port2);

  return made;
}

function launched({
  session,
  early,
  full = false,
}: {
  session: Session;
  early: boolean;
  full?: boolean;
}) {
  const origin = `https://tab-${++launches}.example.test`;
  let standing = session;
  const asked: Asked[] = [];
  const failures: WorkerFailure[] = [];
  const reloads: string[] = [];
  const measured: string[] = [];
  const storage = memoryStorage();
  const renames: PromiseWithResolvers<Response>[] = [];

  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const { method, url, headers } = new Request(input, init);
    const { pathname, searchParams, origin: asking } = new URL(url);

    if (asking !== origin) return new Response(null, { status: 503 });
    asked.push({ method, pathname, headers });

    if (pathname === SESSION) return jsonResponse(sessionBody(standing));

    if (pathname === SIGN_OUT) {
      standing = undefined;

      return jsonResponse({ success: true });
    }

    if (standing === undefined) return new Response(null, { status: HTTP_STATUS.UNAUTHORIZED });

    if (pathname === TASK_LIST_READ.path) {
      if (searchParams.get(LIVE_POLL.SYNC)) return new Promise<Response>(() => undefined);

      return jsonResponse(taskListOf(`${standing}'s task`));
    }

    if (method !== HTTP_METHOD.GET && pathname.startsWith(HOSTED_SERVICE_PATH.TASKS)) {
      const answer = Promise.withResolvers<Response>();
      renames.push(answer);

      return answer.promise;
    }

    return new Response(null, { status: 503 });
  });

  const line = channel();
  const acts = channel();
  let uncaught: Parameters<Parameters<typeof runWebHostWorker>[0]["onUncaught"]>[0] | undefined;

  runWebHostWorker({
    end: line.port2,
    sessionPath: SESSION,
    onUncaught: (listener) => {
      uncaught = listener;
    },
  });
  line.port2.start();

  const host: Remote<HostWorker & HostWorkerTold> = wrap(line.port1);
  const ignored = () => undefined;

  const page: HostPage & WorkerTells = {
    currentAddress: () => "/acme/tasks",
    leaveFor: ignored,
    takeSignInLeft: () => false,
    open: ignored,
    openMail: ignored,
    reload: () => void reloads.push("reload"),
    askUpdate: ignored,
    focus: ignored,
    notice: async () => false,
    badge: ignored,
    chime: ignored,
    count: ignored,
    attachTerminal: ignored,
    copyText: ignored,
    copyImage: ignored,
    copyRich: ignored,
    saveFile: () => true,
    stored: (item) => {
      if (full) throw new DOMException("No room", "QuotaExceededError");
      putItem(storage, item);
    },
    failed: (failure) => void failures.push(failure),
    measured: (_send, name) => void measured.push(name),
  };

  expose(page, line.port1);

  host.sessionRead(
    early
      ? {
          status: session === undefined ? HTTP_STATUS.UNAUTHORIZED : HTTP_STATUS.OK,
          body: session === undefined ? "" : JSON.stringify(sessionBody(session)),
        }
      : undefined,
  );
  host.online(true);
  host.shown(true);

  const started = host.start(
    { run: { origin, appVersion: "1.2.3" }, stored: hostItemsIn(storage) },
    transfer(acts.port2, [acts.port2]),
  );

  const client: ActPortClient = createORPCClient(new RPCLink({ port: acts.port1 }));
  acts.port1.start();

  const followed = async () => {
    await started;
    const stream = await client.pushes();
    reading.push(async () => void (await stream.return?.(undefined)));
    let names: readonly string[] = [];

    const listTasks = async () => {
      const { taskList } = await host.requestAppState();
      names = taskList?.tasks.map(({ name }) => name) ?? [];
    };

    const follow = followAppStateOver(
      {
        requestAppState: host.requestAppState,
        onAppState: (listener: (delivery: AppStateDelivery) => void) => {
          void (async () => {
            for await (const { push, payload } of stream) {
              if (push === PUSH.APP_STATE) listener(payload);
            }
          })();

          return () => undefined;
        },
      },
      () => undefined,
      (message, cause) => assert.fail(new Error(message, { cause })),
      {
        heard: ({ taskList }) => void (taskList !== undefined && listTasks()),
        read: (_state, { tasks }) => {
          names = tasks.map(({ name }) => name);
        },
      },
    );

    await follow.written;

    return {
      state: () => follow.held() ?? assert.fail("The state was not read"),
      tasks: () => names,
    };
  };

  return {
    host,
    client,
    started,
    followed,
    asked,
    failures,
    measured,
    reloads,
    storage,
    renames,
    become: (next: Session) => {
      standing = next;
    },
    throwUncaught: (cause: Error) => uncaught?.(cause),
    asks: (pathname: string) => asked.filter((each) => each.pathname === pathname).length,
  };
}

describe("a tab's host in its worker", () => {
  it("starts as the page's early session, and asks for no second one", async () => {
    const tab = launched({ session: "ada", early: true });
    const { state, tasks } = await tab.followed();

    assert.deepEqual(state().account, accountOf("ada"));
    assert.equal(state().run.appVersion, "1.2.3");
    await vi.waitFor(() => assert.deepEqual(tasks(), ["ada's task"]));
    await vi.waitFor(() => assert.ok(tab.measured.includes("sync.read.catch_ups")));
    assert.equal(tab.asks(SESSION), 0);
    assert.ok(tab.asked.every(({ headers }) => !headers.has("authorization")));
  });

  it("takes the page's early refusal as signed out, and asks for no second one", async () => {
    const tab = launched({ session: undefined, early: true });
    const { state } = await tab.followed();

    assert.deepEqual(state().account, { status: ACCOUNT_STATUS.SIGNED_OUT });
    assert.equal(tab.asks(SESSION), 0);
  });

  it("asks for the session itself where the page's early read got no answer", async () => {
    const tab = launched({ session: "ada", early: false });
    const { state } = await tab.followed();

    assert.deepEqual(state().account, accountOf("ada"));
    assert.equal(tab.asks(SESSION), 1);
  });

  it("pushes each slice the page's own words move", async () => {
    const tab = launched({ session: "ada", early: true });
    const { state } = await tab.followed();

    tab.host.notifications(NOTIFICATIONS_STATUS.ON);
    tab.host.online(false);

    await vi.waitFor(() => {
      assert.equal(state().notifications.status, NOTIFICATIONS_STATUS.ON);
      assert.equal(state().network.online, false);
    });
  });

  it("draws a write before the service answers, and takes it back once refused", async () => {
    const tab = launched({ session: "ada", early: true });
    const { tasks } = await tab.followed();
    await vi.waitFor(() => assert.deepEqual(tasks(), ["ada's task"]));

    const renamed = tab.client[TASKS_ACT_KIND.TASKS_RENAME]({ taskId: TASK, name: "Renamed" });
    await vi.waitFor(() => assert.deepEqual(tasks(), ["Renamed"]));
    await vi.waitFor(() => assert.equal(tab.renames.length, 1));
    tab.renames[0]?.resolve(jsonResponse({ error: "not-found" }, HTTP_STATUS.NOT_FOUND));

    await renamed.catch(() => undefined);
    await vi.waitFor(() => assert.deepEqual(tasks(), ["ada's task"]));
  });

  it("keeps a setting in the page's storage, and reads one another tab saved", async () => {
    const tab = launched({ session: "ada", early: true });
    const { state } = await tab.followed();
    const turns = () => state().settings?.stored.turnNotifications;
    const before = tab.storage.getItem(FILES_KEY);
    const setItem = vi.spyOn(tab.storage, "setItem");

    await tab.client[SETTINGS_ACT_KIND.SETTING_UPDATE]({
      field: "turnNotifications",
      value: false,
    });
    await vi.waitFor(() => assert.equal(turns(), false));
    await vi.waitFor(() => assert.notEqual(tab.storage.getItem(FILES_KEY), before));
    assert.ok(setItem.mock.calls.every(([, value]) => !value.includes("settings.json.tmp")));

    tab.host.storedElsewhere([
      FILES_KEY,
      (tab.storage.getItem(FILES_KEY) ?? "").replace(
        String.raw`\"turnNotifications\": false`,
        String.raw`\"turnNotifications\": true`,
      ),
    ]);
    await vi.waitFor(() => assert.equal(turns(), true));
  });

  it("keeps the setting that stood where the page's storage refuses the write", async () => {
    const tab = launched({ session: "ada", early: true, full: true });
    const { state } = await tab.followed();
    const turns = () => state().settings?.stored.turnNotifications;
    const before = turns();

    const answered = await tab.client[SETTINGS_ACT_KIND.SETTING_UPDATE]({
      field: "turnNotifications",
      value: false,
    });

    assert.equal(answered.status, ACTION_RESULT_STATUS.REJECTED);
    assert.equal(turns(), before);
    assert.equal(tab.storage.getItem(FILES_KEY), null);
  });

  it("signs out: the page reloads, and nothing of the account stays drawn or stored", async () => {
    const tab = launched({ session: "ada", early: true });
    const { state, tasks } = await tab.followed();
    const stored = () => JSON.stringify(hostItemsIn(tab.storage));
    await vi.waitFor(() => assert.deepEqual(tasks(), ["ada's task"]));

    await tab.client[ACCOUNT_ACT_KIND.ACCOUNT_SIGN_OUT]();

    await vi.waitFor(() => {
      assert.deepEqual(state().account, { status: ACCOUNT_STATUS.SIGNED_OUT });
      assert.deepEqual(tasks(), []);
      assert.deepEqual(tab.reloads, ["reload"]);
      assert.ok(!stored().includes("ada@example.com") && !stored().includes("ada's task"));
    });
  });

  it("follows another account that signed in on this browser, and drops the first's rows", async () => {
    const tab = launched({ session: "ada", early: true });
    const { state, tasks } = await tab.followed();
    const stored = () => JSON.stringify(hostItemsIn(tab.storage));
    await vi.waitFor(() => assert.deepEqual(tasks(), ["ada's task"]));

    tab.become("bob");
    tab.host.revisited();

    await vi.waitFor(() => {
      assert.deepEqual(state().account, accountOf("bob"));
      assert.deepEqual(tasks(), ["bob's task"]);
    });
    assert.deepEqual(tab.reloads, ["reload"]);
    assert.deepEqual(tab.reloads, ["reload"]);
    assert.ok(!stored().includes("ada@example.com") && !stored().includes("ada's task"));
  });

  it("hands the page what nothing in the worker caught, as its only report once the host stands", async () => {
    const tab = launched({ session: undefined, early: true });
    await tab.started;
    assert.deepEqual(tab.throwUncaught(new TypeError("lost")), { pageAwaitsStart: false });

    await vi.waitFor(() =>
      assert.deepEqual(
        tab.failures.map(({ name, message }) => ({ name, message })),
        [{ name: "TypeError", message: "lost" }],
      ),
    );
  });
});
