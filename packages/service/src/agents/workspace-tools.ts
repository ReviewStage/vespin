import type { Agent } from "@repo/database/models/agent-store";
import { machineOwnerOf } from "@repo/database/models/machine-command-store";
import type { TaskStoreEffect } from "@repo/database/models/task-store";
import { readAccountName } from "@repo/database/models/workspace-store";
import type { ConversationTarget } from "@repo/database/models/writer";
import { AGENT_TOOL } from "@repo/features/agent-tools";
import { MACHINE_COMMAND_KIND } from "@repo/features/machine-command-wire";
import { RUN_ON_MAC_OFF, type RunOnMacStanding } from "@repo/wire/agents";
import type { DefaultMachine } from "@repo/wire/task-followers";
import { Effect, Option } from "effect";
import { routedCall } from "./machine-command.js";
import { defaultMachinesOf, MACHINE_ROUTE } from "./machine-routing.js";
import { offers } from "./tool-catalog/catalog.js";
import { standingOfAgent } from "./tool-catalog/gates.js";

export function runOnMacStanding(agent: Agent, target: ConversationTarget) {
  return Effect.gen(function* () {
    if (!offers(yield* standingOfAgent(Option.some(agent)), AGENT_TOOL.RUN_ON_MAC)) {
      return undefined;
    }

    const route = yield* routedCall(target, MACHINE_COMMAND_KIND.SHELL, undefined);

    const { machine } = route;

    if (machine !== undefined) {
      const named = { id: machine.id, name: machine.name };
      const on = route.kind === MACHINE_ROUTE.MACHINE;

      const standing: RunOnMacStanding = on
        ? { on, owner: machine.owner, machine: named }
        : { on, reason: RUN_ON_MAC_OFF.MAC_AWAY, owner: machine.owner, machine: named };

      return standing;
    }

    const userId = yield* machineOwnerOf(target);
    const owner = { userId, name: (yield* readAccountName(userId)) ?? "" };

    const standing: RunOnMacStanding = { on: false, reason: RUN_ON_MAC_OFF.MAC_AWAY, owner };

    return standing;
  });
}

export function defaultMachineChoices(
  target: ConversationTarget,
): TaskStoreEffect<readonly DefaultMachine[]> {
  return Effect.map(defaultMachinesOf(target), (machines) =>
    machines.map(({ id, name, owner, platform, online }) => ({
      id,
      name,
      owner,
      platform,
      online,
    })),
  );
}
