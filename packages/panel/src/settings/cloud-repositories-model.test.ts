import { describe, expect, it } from "vitest";
import {
  cloudOwnerLine,
  cloudRepositoryLine,
  cloudRepositoryOwners,
} from "./cloud-repositories-model.js";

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
      owners.map(({ login, repositories }) => ({
        login,
        rows: repositories.map((each) => [each.name, cloudRepositoryLine(each)]),
      })),
    ).toEqual([
      {
        login: "acme",
        rows: [
          ["API", "Setup script"],
          ["web", "2 run actions"],
          ["blank", undefined],
          ["relay", undefined],
        ],
      },
      { login: "Globex", rows: [["legacy", "Setup script"]] },
    ]);
  });

  it("counts an owner's set-up repositories on its line", () => {
    const [acme] = cloudRepositoryOwners(["acme/relay", "acme/web"], SETUP);

    expect(acme === undefined ? undefined : cloudOwnerLine(acme)).toBe("4 repositories, 2 set up");
  });
});
