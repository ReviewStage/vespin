import { describe, expect, it } from "vitest";
import { setupCallCard } from "./setup-call-card-model.js";

describe("setupCallCard", () => {
  it("diffs a saved script against the one it replaced", () => {
    const card = setupCallCard({
      tool: "edit_sandbox_setup",
      input: { target: "setup", script: "pnpm install\npnpm build" },
      output: { status: "accepted", repository: "acme/relay", replaced: "pnpm install" },
    });

    expect(card).toEqual({
      kind: "script",
      target: "setup",
      repository: "acme/relay",
      script: "pnpm install\npnpm build",
      refusal: undefined,
      diff: { name: "setup.sh", before: "pnpm install\n", after: "pnpm install\npnpm build\n" },
    });
  });

  it("draws the script unchanged when the answer names nothing it replaced", () => {
    const card = setupCallCard({
      tool: "edit_sandbox_setup",
      input: { target: "install", script: "apt-get install jq" },
      output: { status: "accepted" },
    });

    expect(card).toMatchObject({
      diff: { name: "install.sh", before: "apt-get install jq\n", after: "apt-get install jq\n" },
    });
  });

  it("names a removed run action from the one it replaced, and a refusal by its first sentence", () => {
    const removed = setupCallCard({
      tool: "edit_run_action",
      input: { edit: { operation: "remove", actionId: "one" } },
      output: {
        status: "accepted",
        repository: "acme/relay",
        replaced: {
          id: "one",
          label: "Dev server",
          command: "pnpm dev",
          icon: { kind: "emoji", emoji: "🚀" },
        },
      },
    });

    const refused = setupCallCard({
      tool: "edit_run_action",
      input: { edit: { operation: "add", label: "Lint", command: "pnpm lint" } },
      output: {
        status: "rejected",
        reason: "Not saved: only an owner or admin can change it. Ask one of them.",
      },
    });

    expect([removed, refused]).toEqual([
      {
        kind: "run-action",
        change: "removed",
        repository: "acme/relay",
        label: "Dev server",
        command: "pnpm dev",
        icon: { kind: "emoji", emoji: "🚀" },
        diff: { name: "run-action.sh", before: "pnpm dev\n", after: "" },
        refusal: undefined,
      },
      {
        kind: "run-action",
        change: "added",
        repository: undefined,
        label: "Lint",
        command: "pnpm lint",
        icon: undefined,
        diff: { name: "run-action.sh", before: "pnpm lint\n", after: "pnpm lint\n" },
        refusal: {
          line: "Not saved: only an owner or admin can change it.",
          reason: "Not saved: only an owner or admin can change it. Ask one of them.",
        },
      },
    ]);
  });
});
