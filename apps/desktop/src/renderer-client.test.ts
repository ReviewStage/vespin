import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { readFileSync } from "node:fs";
import { ACCOUNT_STATUS } from "@repo/credentials/snapshot";
import { NO_ROLLOUTS, ROLLOUT, rolloutsFrom } from "@repo/features/rollouts";
import { runModeFor } from "@repo/host";
import { appStateQuery } from "@repo/panel/use-app-state";
import { QueryClient } from "@tanstack/react-query";
import { Context, Effect } from "effect";
import { describe, it, vi } from "vitest";
import { serveRendererClients } from "./main/ipc/renderer-client";
import { hardenedWebPreferences } from "./main/window/hardened-window";
import { forgetRendererClientSignedOut } from "./renderer/forget-renderer-client";
import {
  RENDERER_CLIENT,
  rendererClientArguments,
  rendererClientAtLaunch,
  rendererClientNamed,
} from "./renderer-client";

const SERVICE = "https://service.example.test";

const ON = rolloutsFrom({ [ROLLOUT.DESKTOP_RENDERER_CLIENT]: true });

const preferencesFor = (rollouts: typeof NO_ROLLOUTS) =>
  hardenedWebPreferences({
    preloadPath: "/preload.js",
    runMode: runModeFor({ capture: false, fixture: false }),
    additionalArguments: rendererClientArguments(
      rendererClientAtLaunch({ rollouts, hostedServiceBaseUrl: SERVICE }),
    ),
  });

describe("the window's own client", () => {
  it("is off by default, and its window is made exactly as before", () => {
    assert.equal(
      rendererClientAtLaunch({ rollouts: NO_ROLLOUTS, hostedServiceBaseUrl: SERVICE }),
      undefined,
    );
    assert.deepEqual(
      preferencesFor(NO_ROLLOUTS),
      hardenedWebPreferences({
        preloadPath: "/preload.js",
        runMode: runModeFor({ capture: false, fixture: false }),
      }),
    );
    assert.equal("additionalArguments" in preferencesFor(NO_ROLLOUTS), false);
    assert.equal(rendererClientNamed(["electron", "--type=renderer"]), undefined);
  });

  it("is named to a sandboxed window's preload where the rollout is on", () => {
    const { additionalArguments = [], sandbox, contextIsolation } = preferencesFor(ON);

    assert.equal(sandbox, true);
    assert.equal(contextIsolation, true);
    assert.deepEqual(rendererClientNamed(["electron", ...additionalArguments]), {
      serviceBaseUrl: SERVICE,
    });
  });

  it("has its stores cleared at a sign-out while it is off, and once for each", () => {
    const client = new QueryClient();
    const forgets = vi.fn(async () => undefined);

    const become = (status: string) =>
      client.setQueryData<object>(appStateQuery.queryKey, { account: { status } });

    become(ACCOUNT_STATUS.SIGNED_IN);
    forgetRendererClientSignedOut(client, forgets);
    assert.equal(forgets.mock.calls.length, 0);
    become(ACCOUNT_STATUS.SIGNED_OUT);
    become(ACCOUNT_STATUS.SIGNED_OUT);
    assert.equal(forgets.mock.calls.length, 1);
    become(ACCOUNT_STATUS.SIGNED_IN);
    become(ACCOUNT_STATUS.SIGNED_OUT);
    assert.equal(forgets.mock.calls.length, 2);
  });

  it("leaves the page that loads while it is off with no worker of its own", () => {
    const page = readFileSync(new URL("./renderer/index.html", import.meta.url), "utf8");

    assert.match(page, /worker-src blob:;/u);
    assert.doesNotMatch(page, /connect-src[^;]*'self'/u);
  });
});

describe("the service port a window's client asks through", () => {
  interface Asking {
    readonly url: string;
    readonly parent?: object;
    readonly sender?: object;
  }

  function served() {
    const heard = new EventEmitter();
    const wakes: (() => void)[] = [];
    const panel = {};

    serveRendererClients({
      ipcMain: {
        on: (channel, listener: (event: ReturnType<typeof eventOf>) => void) =>
          heard.on(channel, listener),
      },
      onWake: (woke) => wakes.push(woke),
      trustedSender: (event) => event.senderFrame.url === "file:///renderer-client.html",
      isPanel: (sender) => sender === panel,
      serviceBaseUrl: SERVICE,
      callService: () => Effect.die("no call is made here"),
      openExternal: async () => undefined,
      count: () => undefined,
      services: Context.empty(),
    });

    const portMade = () =>
      Object.assign(new EventEmitter(), { start: vi.fn(), close: vi.fn(), postMessage: vi.fn() });

    const eventOf = (
      port: ReturnType<typeof portMade>,
      { url, parent, sender = panel }: Asking,
    ) => ({ ports: [port], sender, senderFrame: { url, parent: parent ?? null } });

    const ask = (asking: Asking) => {
      const port = portMade();
      heard.emit(RENDERER_CLIENT.CHANNEL, eventOf(port, asking));

      return { port, closed: () => port.emit("close") };
    };

    return { ask, wake: () => wakes.forEach((woke) => void woke()) };
  }

  it("serves the panel's own page, and tells it of a wake until its port closes", () => {
    const { ask, wake } = served();
    const { port, closed } = ask({ url: "file:///renderer-client.html" });

    assert.equal(port.start.mock.calls.length, 1);
    wake();
    assert.deepEqual(port.postMessage.mock.calls, [[{ kind: "woke" }]]);
    closed();
    wake();
    assert.equal(port.postMessage.mock.calls.length, 1);
  });

  it("closes the port of another page, a frame inside the page, or another window", () => {
    const { ask } = served();

    for (const { port } of [
      ask({ url: "https://elsewhere.example.test/" }),
      ask({ url: "file:///renderer-client.html", parent: {} }),
      ask({ url: "file:///renderer-client.html", sender: {} }),
    ]) {
      assert.equal(port.close.mock.calls.length, 1);
      assert.equal(port.start.mock.calls.length, 0);
    }
  });
});
