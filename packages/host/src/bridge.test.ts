import { describe, expect, it } from "vitest";
import { checkedBridge } from "./bridge.js";
import { WINDOW_LINE, windowPortsForwarder } from "./bridge-channels.js";

describe("windowPortsForwarder", () => {
  it("forwards only the window's own first act-port request", () => {
    const window = { name: "window" };
    const framedPage = { name: "framed page" };
    const forwarded: string[] = [];
    const hear = windowPortsForwarder<string, object>(window, (ports) => forwarded.push(...ports));

    hear({ data: WINDOW_LINE, source: framedPage, ports: ["framed"] });
    hear({ data: WINDOW_LINE, source: null, ports: ["sourceless"] });
    hear({ data: "other", source: window, ports: ["other"] });
    hear({ data: WINDOW_LINE, source: window, ports: ["own"] });
    hear({ data: WINDOW_LINE, source: window, ports: ["again"] });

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
