import { describe, expect, it } from "vitest";
import { cloudRepositoryOwners } from "./cloud-repositories-model.js";

const SETUP = {
  setups: [
    { repository: "acme/api", script: "uv sync", updatedAt: 1 },
    { repository: "Globex/legacy", script: "make", updatedAt: 1 },
    { repository: "acme/blank", script: "  ", updatedAt: 1 },
  ],
  runActions: [
    {
      repository: "acme/web",
      updatedAt: 1,
      actions: [
        { id: "dev", label: "Dev server", command: "pnpm dev" },
        { id: "test", label: "Tests", command: "pnpm test" },
      ],
    },
  ],
};

describe("cloudRepositoryOwners", () => {
  it("keeps every saved script and run action under its owner, set-up repositories first", () => {
    const owners = cloudRepositoryOwners(["acme/relay", "acme/web", "ACME/API"], SETUP);

    expect(
      owners.map(({ login, configured, repositories }) => ({
        login,
        configured,
        rows: repositories.map((each) => each.name),
      })),
    ).toEqual([
      { login: "acme", configured: 2, rows: ["API", "web", "blank", "relay"] },
      { login: "Globex", configured: 1, rows: ["legacy"] },
    ]);
  });
});
