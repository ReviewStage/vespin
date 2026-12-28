import { describe, expect, it } from "vitest";
import { checkedBridge } from "./bridge.js";
import { ACT_PORT, actPortForwarder } from "./bridge-channels.js";

describe("actPortForwarder", () => {
  it("forwards only the window's own first act-port request", () => {
    const window = { name: "window" };
    const framedPage = { name: "framed page" };
    const forwarded: string[] = [];
    const hear = actPortForwarder<string, object>(window, (port) => forwarded.push(port));

    hear({ data: ACT_PORT.REQUEST, source: framedPage, ports: ["framed"] });
    hear({ data: ACT_PORT.REQUEST, source: null, ports: ["sourceless"] });
    hear({ data: "other", source: window, ports: ["other"] });
    hear({ data: ACT_PORT.REQUEST, source: window, ports: ["own"] });
    hear({ data: ACT_PORT.REQUEST, source: window, ports: ["again"] });

    expect(forwarded).toEqual(["own"]);
  });
});

describe("checkedBridge", () => {
  it("refuses an app state the contract cannot read", async () => {
    const bridge = checkedBridge({
      requestAppState: () => Promise.resolve({ version: "not a snapshot" }),
      notifyReady: () => undefined,
      pageTaskList: () => undefined,
      wantTaskListRows: () => undefined,
    });

    await expect(bridge.requestAppState()).rejects.toThrow("Invalid bridge response");
  });
});
