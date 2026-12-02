import { test as base, expect } from "@playwright/test";
import { isLocalAddress } from "./local-origin.js";

export const test = base.extend<{ noNetwork: undefined }>({
  noNetwork: [
    async ({ context }, use) => {
      const refused: Array<string> = [];
      const offLoopback = (url: URL): boolean => !isLocalAddress(url);
      await context.route(offLoopback, async (route) => {
        refused.push(route.request().url());
        await route.abort("blockedbyclient");
      });
      await context.routeWebSocket(offLoopback, async (socket) => {
        refused.push(socket.url());
        await socket.close();
      });
      await use(undefined);
      expect(refused, "The journey's browser reached off this machine's loopback").toEqual([]);
    },
    { auto: true },
  ],
});

export { expect };
