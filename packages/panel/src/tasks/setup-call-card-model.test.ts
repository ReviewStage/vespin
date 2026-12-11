import { describe, expect, it } from "vitest";
import { setupCallCard } from "./setup-call-card-model.js";

describe("setupCallCard", () => {
  it("diffs a saved script against the one it replaced, keeping two lines around each change", () => {
    const card = setupCallCard({
      tool: "edit_sandbox_setup",
      input: { target: "setup", script: "a\nb\nc\nd\ne\nf\nG\nh" },
      output: { status: "accepted", repository: "acme/relay", replaced: "a\nb\nc\nd\ne\nf\ng\nh" },
    });

    expect(card).toEqual({
      kind: "script",
      target: "setup",
      repository: "acme/relay",
      script: "a\nb\nc\nd\ne\nf\nG\nh",
      refusal: undefined,
      lines: [
        { text: "…", row: "context" },
        { text: "e", row: "context" },
        { text: "f", row: "context" },
        { text: "g", row: "removed" },
        { text: "G", row: "added" },
        { text: "h", row: "context" },
      ],
    });
  });

  it("draws the script without a diff when the answer names nothing it replaced", () => {
    const card = setupCallCard({
      tool: "edit_sandbox_setup",
      input: { target: "install", script: "apt-get install jq" },
      output: { status: "accepted" },
    });

    expect(card).toMatchObject({ lines: [{ text: "apt-get install jq", row: "context" }] });
  });

  it("names a removed run action from the action it replaced, and a refusal from its reason", () => {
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
      output: { status: "rejected", reason: "Not saved: only an owner or an admin." },
    });

    expect([removed, refused]).toEqual([
      {
        kind: "run-action",
        change: "removed",
        repository: "acme/relay",
        label: "Dev server",
        command: "pnpm dev",
        icon: { kind: "emoji", emoji: "🚀" },
        refusal: undefined,
      },
      {
        kind: "run-action",
        change: "added",
        repository: undefined,
        label: "Lint",
        command: "pnpm lint",
        icon: undefined,
        refusal: "Not saved: only an owner or an admin.",
      },
    ]);
  });
});
