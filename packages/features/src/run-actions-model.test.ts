import assert from "node:assert/strict";
import { test } from "vitest";
import { AGENT_MACHINE } from "./agent-wire.js";
import { agentShellPlace, runActionGroups } from "./run-actions-model.js";
import {
  RUN_ACTION_AVAILABILITY,
  RUN_ACTION_PLACE,
  type RunActionAvailability,
} from "./workspace-sandbox-setup-wire.js";

test("a host VM agent is offered no shell, so no run action or terminal, while a cloud agent's shells run in its sandbox and a Mac agent's on its Mac", () => {
  assert.deepEqual(
    [
      agentShellPlace({ machine: AGENT_MACHINE.DEVICE, interactiveUnavailable: true }),
      agentShellPlace({ machine: undefined }),
      agentShellPlace({ machine: AGENT_MACHINE.DEVICE }),
    ],
    [undefined, RUN_ACTION_PLACE.CLOUD, RUN_ACTION_PLACE.LOCAL],
  );
});

test("run actions stand under each connected repository, the agent's own first or by name where it has none, and carry no label while only its own has any", () => {
  const list = (repository: string, availableIn: RunActionAvailability) => ({
    repository,
    actions: [{ id: repository, label: "Dev server", command: "pnpm dev", availableIn }],
    updatedAt: 0,
  });

  const lists = [
    list("acme/api", RUN_ACTION_AVAILABILITY.BOTH),
    list("acme/docs", RUN_ACTION_AVAILABILITY.LOCAL),
    list("acme/gone", RUN_ACTION_AVAILABILITY.BOTH),
    list("acme/web", RUN_ACTION_AVAILABILITY.BOTH),
    list("other/web", RUN_ACTION_AVAILABILITY.BOTH),
  ];

  const labels = (own: string | null, connected: readonly string[]) =>
    runActionGroups({ lists, own, connected, place: RUN_ACTION_PLACE.CLOUD }).map((group) => [
      group.repository,
      group.label,
    ]);

  assert.deepEqual(
    [
      labels("Acme/Web", ["acme/web", "acme/docs", "acme/api"]),
      labels("acme/web", ["other/web"]),
      labels("acme/web", ["acme/docs"]),
      labels("acme/docs", ["acme/api"]),
      labels(null, ["acme/web", "acme/docs", "acme/api"]),
      labels(null, ["acme/web"]),
    ],
    [
      [
        ["acme/web", "web"],
        ["acme/api", "api"],
      ],
      [
        ["acme/web", "acme/web"],
        ["other/web", "other/web"],
      ],
      [["acme/web", undefined]],
      [["acme/api", "api"]],
      [
        ["acme/api", "api"],
        ["acme/web", "web"],
      ],
      [["acme/web", "web"]],
    ],
  );
});
