import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { _electron, type ElectronApplication } from "@playwright/test";
import { expect, test } from "../../support/signed-in.js";

const TASK_NAME = "Check the desktop signs in";

test.use({ memberAsk: { setupFinished: true, taskName: TASK_NAME } });

interface RefusingProxy {
  readonly address: string;
  readonly refused: ReadonlyArray<string>;
  readonly close: () => Promise<void>;
}

async function refusingProxy(): Promise<RefusingProxy> {
  const refused: Array<string> = [];

  const server = createServer((request, response) => {
    refused.push(request.url ?? "");
    response.writeHead(403).end();
  });

  server.on("connect", (request, socket) => {
    refused.push(`https://${request.url ?? ""}`);
    socket.end("HTTP/1.1 403 Forbidden\r\n\r\n");
  });

  await new Promise<void>((listening) => server.listen(0, "127.0.0.1", listening));
  // SAFETY: a server listening on a TCP port answers its address as an `AddressInfo`.
  const { port } = server.address() as AddressInfo;

  return {
    address: `127.0.0.1:${port}`,
    refused,
    close: () => new Promise((closed) => server.close(() => closed())),
  };
}

interface OpenedAddresses {
  e2eOpened?: Array<string>;
}

async function holdOpens(app: ElectronApplication): Promise<void> {
  await app.evaluate(({ shell }) => {
    const opened: Array<string> = [];
    // SAFETY: the main process's global holds no `e2eOpened` but the one this stub writes.
    (globalThis as OpenedAddresses).e2eOpened = opened;
    shell.openExternal = async (url) => {
      opened.push(url);
    };
  });
}

function withoutLoginPrompt(authorize: string): string {
  const url = new URL(authorize);
  url.searchParams.delete("prompt");

  return url.toString();
}

async function firstOpened(app: ElectronApplication): Promise<string> {
  let first: string | undefined;

  await expect
    .poll(async () => {
      // SAFETY: `holdOpens` wrote `e2eOpened` as an array of the addresses asked for, or nothing yet stands there.
      first = await app.evaluate(() => (globalThis as OpenedAddresses).e2eOpened?.[0]);

      return first;
    })
    .toBeDefined();

  // SAFETY: the poll above passes only once `first` holds an address.
  return first as string;
}

test("the packaged app signs in on a fresh profile and shows the task list", async ({
  page,
  baseURL,
  signedIn,
}) => {
  test.setTimeout(180_000);
  const executablePath = process.env.APP_E2E_DESKTOP_EXECUTABLE;

  if (executablePath === undefined || baseURL === undefined) {
    throw new Error("The desktop project runs only with APP_E2E_DESKTOP_EXECUTABLE and a baseURL");
  }

  const stateRoot = await mkdtemp(path.join(tmpdir(), "vespin-e2e-desktop-"));
  let proxy: RefusingProxy | undefined;
  let app: ElectronApplication | undefined;

  try {
    proxy = await refusingProxy();

    app = await _electron.launch({
      executablePath,
      args: [`--proxy-server=${proxy.address}`],
      env: {
        ...process.env,
        APP_ACCOUNT_BASE_URL: `${baseURL}/api/auth`,
        APP_STATE_ROOT: stateRoot,
      },
    });

    await holdOpens(app);
    const window = await app.firstWindow();
    const signIn = window.getByRole("region", { name: /^Sign in to / });
    await signIn.getByRole("button", { name: "Continue with GitHub" }).click();
    await page.goto(withoutLoginPrompt(await firstOpened(app)));

    await expect(signIn).toBeHidden({ timeout: 60_000 });
    expect(signedIn.taskId).toBeDefined();
    await window.getByRole("button", { name: "Tasks", exact: true }).click();
    await expect(window.getByText(TASK_NAME).first()).toBeVisible();
  } finally {
    await app?.close();
    await proxy?.close();
    await rm(stateRoot, { recursive: true, force: true });
  }

  expect(proxy.refused, "The app reached off this machine's loopback").toEqual([]);
});
