import { describe, expect, it } from "vitest";
import { inWorkspaceOrder, workspaceOrderMoved } from "./index.js";

const listed = (...ids: readonly string[]) => ids.map((id) => ({ id }));

describe("inWorkspaceOrder", () => {
  it("lists the placed workspaces in the member's order, then the unplaced ones as they came", () => {
    const placed = inWorkspaceOrder(
      listed("personal", "acme", "beta", "joined"),
      JSON.stringify(["beta", "left", "personal", "acme"]),
    );

    expect(placed.map(({ id }) => id)).toEqual(["beta", "personal", "acme", "joined"]);
  });
});

describe("workspaceOrderMoved", () => {
  it("places the moved workspace at the index it was dropped on", () => {
    const moved = workspaceOrderMoved(listed("personal", "acme", "beta"), 0, 2);

    expect(moved).toBe(JSON.stringify(["acme", "beta", "personal"]));
  });
});
