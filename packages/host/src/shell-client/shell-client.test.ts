import assert from "node:assert/strict";
import { describe, it } from "@effect/vitest";
import { ACCOUNT_PROVIDER, ACCOUNT_STATUS, type AccountSnapshot } from "@repo/credentials/snapshot";
import { fixedBearer, HOSTED_SERVICE_PATH } from "@repo/features";
import { PRODUCT_EVENT, type ProductEvent } from "@repo/features/analytics";
import { LIVE_READ } from "@repo/features/live-wire";
import { IDLE_TASKS_VIEW } from "@repo/features/tasks-view";
import { HTTP_METHOD } from "@repo/wire";
import { jsonResponse, type RecordedRequest, recordingHttpClient } from "@repo/wire/testing";
import { Context, Effect, Layer } from "effect";
import * as HttpClient from "effect/http/HttpClient";
import { afterEach, vi } from "vitest";
import { type AppStateSnapshot, RUN_PROFILE } from "../app-state.js";
import { AppStateStore, initialAppState } from "../client/index.js";
import {
  ACCOUNT_ACT_KIND,
  type ActPortClient,
  AGENT_ACT_KIND,
  HOST_ACTS,
  PLATFORM_PORT_ACT_KIND,
  SETTINGS_ACT_KIND,
  TASKS_ACT_KIND,
} from "../contract/index.js";
import { runModeFor } from "../run-mode.js";
import { SERVICE_CALL_AS, serviceCalls } from "../service-calls.js";
import { memoryStorage } from "../web-store/index.js";
import {
  messagePortEnd,
  runShellWorker,
  serveShellClient,
  shellClientActs,
  shellDoors,
  shellReadsOnly,
  shellStateOf,
  startShellWorker,
  workerLine,
} from "./index.js";
import { signedMark } from "./shell-port.js";

const SERVICE = "https://service.example.test";

const THINGS = HOSTED_SERVICE_PATH.TASKS;

const ACCOUNT = "account-secret";

const SESSION = "session-secret";

const ADA: AccountSnapshot = {
  status: ACCOUNT_STATUS.SIGNED_IN,
  id: "ada",
  email: "ada@example.com",
  provider: ACCOUNT_PROVIDER.GITHUB,
};

const BOB: AccountSnapshot = {
  status: ACCOUNT_STATUS.SIGNED_IN,
  id: "bob",
  email: "bob@example.com",
  provider: ACCOUNT_PROVIDER.GITHUB,
};

const SIGNED_OUT: AccountSnapshot = { status: ACCOUNT_STATUS.SIGNED_OUT };

const closing: MessagePort[] = [];

afterEach(() => {
  for (const port of closing.splice(0)) port.close();
  vi.unstubAllGlobals();
});

function channel(): MessageChannel {
  const made = new MessageChannel();
  closing.push(made.port1, made.port2);

  return made;
}

function shellState(
  account: AccountSnapshot,
  patch: Partial<AppStateSnapshot> = {},
): AppStateSnapshot {
  return {
    window: { fullScreen: false },
    ...new AppStateStore(
      initialAppState(
        {
          launch: { profile: RUN_PROFILE.IDLE, captureMode: false, fixtureMode: false },
          runMode: runModeFor({ capture: false, fixture: false }),
          appVersion: "1.2.3",
          packaged: true,
          platform: "darwin",
        },
        false,
        [],
      ),
      Context.empty(),
    ).snapshot(),
    account,
    ...patch,
  };
}

function shell(
  respond: (request: RecordedRequest) => Response | Promise<Response>,
  account: () => string | undefined = () => "ada",
) {
  const service = recordingHttpClient(respond);

  const http = Context.get(
    Effect.runSync(Effect.scoped(Layer.build(service.layer))),
    HttpClient.HttpClient,
  );

  const opened: string[] = [];
  const counted: ProductEvent[] = [];
  const { port1, port2 } = channel();

  const served = serveShellClient(messagePortEnd(port1), {
    serviceBaseUrl: SERVICE,
    callService: serviceCalls({
      http,
      serviceBaseUrl: SERVICE,
      credential: fixedBearer(ACCOUNT),
      sessionCredential: fixedBearer(SESSION),
      accountId: account,
    }),
    openExternal: async (url) => void opened.push(url),
    count: (event) => counted.push(event),
    services: Context.empty(),
  });

  port1.start();

  return { port: port2, requests: service.requests, opened, counted, served };
}

function doorsOver(port: MessagePort) {
  const doors = shellDoors(messagePortEnd(port), SERVICE);
  port.start();

  return doors;
}

describe("the shell's service port", () => {
  it("signs a call in the shell, and hands back neither the token nor a cookie", async () => {
    const { port, requests } = shell(
      () => new Response("[1]", { status: 201, headers: { "set-cookie": "a=b", etag: "v1" } }),
    );

    const answer = await doorsOver(port).fetch(`${SERVICE}${THINGS}?after=2`, {
      method: HTTP_METHOD.POST,
      body: '{"a":1}',
      headers: { authorization: signedMark(SERVICE_CALL_AS.ACCOUNT, "ada"), "x-kept": "yes" },
    });

    assert.equal(answer.status, 201);
    assert.equal(await answer.text(), "[1]");
    assert.equal(answer.headers.get("etag"), "v1");
    assert.equal(answer.headers.get("set-cookie"), null);
    const [sent] = requests;
    assert.equal(sent?.pathname, THINGS);
    assert.equal(sent?.body, '{"a":1}');
    assert.equal(sent?.headers.get("authorization"), `Bearer ${ACCOUNT}`);
    assert.equal(sent?.headers.get("x-kept"), "yes");
  });

  it("signs a session's call with the session", async () => {
    const { port, requests } = shell(() => jsonResponse({}));

    await doorsOver(port).fetch(`${SERVICE}${THINGS}`, {
      headers: { authorization: signedMark(SERVICE_CALL_AS.SESSION, "ada") },
    });

    assert.equal(requests[0]?.headers.get("authorization"), `Bearer ${SESSION}`);
  });

  it("refuses a write for an account that is no longer the shell's, rather than leave it to be sent again", async () => {
    const { port, requests } = shell(
      () => jsonResponse({}),
      () => "bob",
    );

    const answer = await doorsOver(port).fetch(`${SERVICE}${THINGS}`, {
      method: HTTP_METHOD.POST,
      body: "{}",
      headers: { authorization: signedMark(SERVICE_CALL_AS.ACCOUNT, "ada") },
    });

    assert.equal(answer.status, 401);
    assert.equal(requests.length, 0);
  });

  it.for([
    "/api/auth/get-session",
    "/api/auth",
    "/x/../api/auth/token",
    "/%61pi/auth/token",
    ["", "api", "", "auth", "token"].join("/"),
    "@elsewhere.example.test/",
  ])("refuses to send %s", async (path) => {
    const { port, requests } = shell(() => jsonResponse({}));
    const answered = Promise.withResolvers<unknown>();
    port.addEventListener("message", (event) => answered.resolve(event.data));
    port.start();
    port.postMessage({ kind: "call", id: 1, method: HTTP_METHOD.GET, path, headers: {} });

    assert.deepEqual(await answered.promise, { kind: "failed", id: 1 });
    assert.equal(requests.length, 0);
  });

  it("reaches no other origin", async () => {
    const { port, requests } = shell(() => jsonResponse({}));

    await assert.rejects(doorsOver(port).fetch(`https://elsewhere.example.test${THINGS}`));
    assert.equal(requests.length, 0);
  });

  it("lets go of a call its asker left", async () => {
    const held = Promise.withResolvers<Response>();
    const { port } = shell(() => held.promise);
    const leaving = new AbortController();
    const asked = doorsOver(port).fetch(`${SERVICE}${THINGS}`, { signal: leaving.signal });
    setTimeout(() => leaving.abort(new Error("left")), 5);

    await assert.rejects(asked, /left/u);
  });

  it("fails what waits once the shell's end closes", async () => {
    const { port } = shell(() => new Promise<Response>(() => undefined));
    const asked = doorsOver(port).fetch(`${SERVICE}${THINGS}`);
    setTimeout(() => port.close(), 5);

    await assert.rejects(asked, /closed/u);
  });

  it("opens only web addresses, and says so when it does not", async () => {
    const { port, opened } = shell(() => jsonResponse({}));
    const doors = doorsOver(port);

    await doors.openExternal("https://github.com/a/b");

    for (const url of ["file:///etc/passwd", "http://plain.example.test", "javascript:1", "x"]) {
      await assert.rejects(doors.openExternal(url));
    }

    assert.deepEqual(opened, ["https://github.com/a/b"]);
  });

  it("counts an event only where the event's own guard reads it, and tells of a wake", async () => {
    const { port, counted, served } = shell(() => jsonResponse({}));
    const doors = doorsOver(port);
    const woke = Promise.withResolvers<void>();
    doors.onWoke(woke.resolve);
    const event = { name: PRODUCT_EVENT.SETTINGS_RESET, at: 1_800_000_000_000, properties: {} };
    port.postMessage({ kind: "event", event: { ...event, name: "made.up" } });
    port.postMessage({ kind: "event", event });
    await doors.openExternal("https://vespin.dev");
    served.woke();
    await woke.promise;

    assert.deepEqual(
      counted.map(({ name }) => name),
      [PRODUCT_EVENT.SETTINGS_RESET],
    );
  });
});

describe("the shell's acts", () => {
  const answering = (heard: (string | symbol)[]) => {
    const held = new Map<string | symbol, () => Promise<void>>();

    // SAFETY: the test asks only through the kinds it names, each answered alike.
    return new Proxy({} as ActPortClient, {
      get: (_, kind) => {
        const answer = held.get(kind) ?? (async () => void heard.push(kind));
        held.set(kind, answer);

        return answer;
      },
    });
  };

  it("sends the Mac's own acts to the shell, the rest to the client, and three to both", async () => {
    const shellHeard: (string | symbol)[] = [];
    const clientHeard: (string | symbol)[] = [];
    const shellPort = answering(shellHeard);
    const clientPort = answering(clientHeard);
    const acts = shellClientActs(shellPort, clientPort);

    for (const kind of [
      ...Object.values(PLATFORM_PORT_ACT_KIND),
      ...Object.values(ACCOUNT_ACT_KIND),
      SETTINGS_ACT_KIND.SETTING_UPDATE,
      HOST_ACTS.MACHINE_COMMAND_ANSWER.kind,
      HOST_ACTS.COMPUTER_USE_STATUS_FOLLOW.kind,
      TASKS_ACT_KIND.WEB_OPEN,
    ]) {
      assert.equal(acts[kind], shellPort[kind], kind);
    }

    assert.equal(acts.pushes, clientPort.pushes);
    assert.equal(acts[AGENT_ACT_KIND.AGENTS_LIST], clientPort[AGENT_ACT_KIND.AGENTS_LIST]);

    await acts[AGENT_ACT_KIND.AGENTS_SHOWN]({ agentId: null });
    assert.deepEqual(shellHeard, [AGENT_ACT_KIND.AGENTS_SHOWN]);
    assert.deepEqual(clientHeard, [AGENT_ACT_KIND.AGENTS_SHOWN]);
  });
});

describe("the shell's document beside its window's client", () => {
  it("keeps the Mac's reads and leaves the account's to the client", () => {
    const state = shellState(ADA);
    const read = shellReadsOnly(state);

    assert.equal(read[LIVE_READ.THIS_MAC_HOST], state[LIVE_READ.THIS_MAC_HOST]);
    assert.equal(read.tasks, IDLE_TASKS_VIEW);
    assert.equal(read.settings, state.settings);
    assert.equal(read.account, ADA);
  });
});

describe("the shell's client in its worker", () => {
  function launched(account: AccountSnapshot) {
    let holder = account;
    vi.stubGlobal("fetch", () => assert.fail("the worker reached the network itself"));

    const { port, requests } = shell(
      () => new Response(null, { status: 503 }),
      () => (holder.status === ACCOUNT_STATUS.SIGNED_IN ? holder.id : undefined),
    );

    const line = channel();
    const acts = channel();
    const reports: string[] = [];
    const storage = memoryStorage();
    runShellWorker(workerLine(line.port2));
    line.port2.start();

    const worker = startShellWorker({
      line: workerLine(line.port1),
      storage,
      serviceBaseUrl: SERVICE,
      shell: shellStateOf(shellState(account)),
      acts: acts.port2,
      service: port,
      report: (message) => reports.push(message),
    });

    line.port1.start();

    return {
      worker,
      requests,
      storage,
      become: (next: AccountSnapshot, patch?: Partial<AppStateSnapshot>) => {
        holder = next;
        worker.tellShell(shellStateOf(shellState(next, patch)));
      },
    };
  }

  it("reads the service as the shell's account, and answers the shell's own slices", async () => {
    const { worker, requests, become } = launched(ADA);
    await worker.ready;
    const read = await worker.bridge.requestAppState();

    assert.deepEqual(read.account, ADA);
    assert.equal(read.run.appVersion, "1.2.3");
    await vi.waitFor(() =>
      assert.ok(requests.some(({ pathname }) => pathname === HOSTED_SERVICE_PATH.ACCOUNT_ACCESS)),
    );

    for (const { pathname, headers } of requests) {
      assert.match(
        headers.get("authorization") ?? "",
        /^Bearer (account|session)-secret$/u,
        pathname,
      );
    }

    become(ADA, { window: { fullScreen: true } });
    await vi.waitFor(async () =>
      assert.equal((await worker.bridge.requestAppState()).window.fullScreen, true),
    );
  });

  it("follows the shell from one account to none to another", async () => {
    const { worker, requests, become } = launched(ADA);
    await worker.ready;
    become(SIGNED_OUT);
    await vi.waitFor(async () =>
      assert.deepEqual((await worker.bridge.requestAppState()).account, SIGNED_OUT),
    );
    const before = requests.length;
    become(BOB);
    await vi.waitFor(async () => {
      assert.deepEqual((await worker.bridge.requestAppState()).account, BOB);
      assert.ok(requests.length > before);
    });
  });

  it("asks nothing of the service while signed out", async () => {
    const { worker, requests } = launched(SIGNED_OUT);
    await worker.ready;

    assert.deepEqual((await worker.bridge.requestAppState()).account, SIGNED_OUT);
    assert.deepEqual(
      requests.filter(({ headers }) => headers.has("authorization")),
      [],
    );
  });
});
