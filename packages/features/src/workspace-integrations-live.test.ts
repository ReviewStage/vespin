import { describe, expect, it } from "vitest";
import { linearReachable } from "./workspace-integrations-live.js";

describe("linearReachable", () => {
  it("keeps a connected Linear organization reachable after the deployment stops offering installs", () => {
    expect(
      linearReachable({ configured: false, organizations: [{ organizationId: "linear-acme" }] }),
    ).toBe(true);
  });

  it("offers Linear to a workspace the deployment holds the app for", () => {
    expect(linearReachable({ configured: true, organizations: [] })).toBe(true);
  });

  it("hides Linear where nothing is connected and no install is offered", () => {
    expect(linearReachable({ configured: false, organizations: [] })).toBe(false);
  });
});
