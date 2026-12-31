import { memberDb } from "@repo/database/core/scoped-db";
import type { Agent } from "@repo/database/models/agent-store";
import { devicesSeenSince } from "@repo/database/models/device-store";
import { commandMachinesOf } from "@repo/database/models/machine-command-store";
import type { ConversationTarget } from "@repo/database/models/writer";
import { AGENT_TOOL } from "@repo/features/agent-tools";
import { AGENT_MACHINE, MAC_PRESENCE } from "@repo/features/agent-wire";
import { DEVICE_PLATFORM } from "@repo/features/device-agent-wire";
import { machineName } from "@repo/features/machine-name";
import type { TeammateMac } from "@repo/features/models-wire";
import { Clock, Effect, Option, Result, Schema } from "effect";
import { ACTION_RESULT_STATUS, type UnparsedWireValue, type WireRecord } from "../core.js";
import { agentToolRejected, orStoreRefusal } from "./agent-tools.js";
import { teammateMacOffers, workspaceMacOffers } from "./coder-host/agent-runtime-choice.js";
import { defaultMachinesOf, macConnectNeedOf, macConnectWords } from "./machine-routing.js";

const MACHINE_KIND = {
  MAC: "mac",
  HOST: "host",
} as const;

const COMPUTER_USE = {
  ON: "on",
  OFF: "off",
  ASKS_THE_MAC: "decided-on-the-mac",
} as const;

const LIST_MACHINES_REFUSAL = {
  UNREADABLE: "Not listed: list_machines takes no input; call it with {}.",
} as const;

const LIST_MACHINES_INPUT = Schema.Struct({});

const readAsked = Schema.decodeUnknownResult(LIST_MACHINES_INPUT);

export const LIST_MACHINES_TOOL = {
  name: AGENT_TOOL.LIST_MACHINES,
  description:
    "List the machines you may name: runsOn, each place " +
    `${AGENT_TOOL.START_AGENT} may run an agent, the cloud, each Mac and host of the member ` +
    "who started you, and each teammate's Mac that runs agents, online and not paused, by id, " +
    "name, and a teammate's by owner, with the runsOn value to pass as it stands and whether it " +
    `is online; an agent started on a teammate's Mac is theirs; and macTools, each machine ${AGENT_TOOL.RUN_ON_MAC} and ${AGENT_TOOL.COMPUTER} ` +
    "may reach from this conversation (your task's assignee's, or your starter's where it has " +
    "none, and those of followers of your task, or of you where you are a Manager, who let its " +
    "agents use theirs), by id, name, and owner, " +
    "with whether it is online, its command mode (never, ask, or always), and whether it lets " +
    "agents use its apps (on, off, or decided-on-the-mac). A member can change these in Settings " +
    "at any time, so list again right before you ask one to change them. Pass a machine's id or name as " +
    "`machine` to those tools to run there, as their `machine` says. Where your task's assignee or starter has no Mac connected at " +
    "all, connectMac names them and says what they need; carry on with what you can do " +
    "without their Mac.",
  inputSchema: LIST_MACHINES_INPUT,
} as const;

export const MEMBER_LIST_MACHINES_DESCRIPTION =
  `List the places ${AGENT_TOOL.START_AGENT} may run the member's agents (runsOn): the cloud and ` +
  "each of the member's own Macs and hosts, by id and name, and each teammate's Mac that runs " +
  "agents, online and not paused, by id, name, and owner, with the runsOn value to pass as it " +
  "stands and whether it is online. An agent started on a teammate's Mac is theirs.";

function computerUseOf(switched: boolean | null) {
  if (switched === null) return COMPUTER_USE.ASKS_THE_MAC;

  return switched ? COMPUTER_USE.ON : COMPUTER_USE.OFF;
}

const runsOnOf = (userId: string, teammateMacs: readonly TeammateMac[]) =>
  Effect.gen(function* () {
    const devices = yield* devicesSeenSince(yield* memberDb(userId), new Date(0));
    const now = yield* Clock.currentTimeMillis;

    return [
      { runsOn: { machine: AGENT_MACHINE.VERCEL }, name: "Cloud", online: true },
      ...devices
        .filter((device) => device.agentsPausedAt === null)
        .map((device) => ({
          runsOn: { machine: AGENT_MACHINE.DEVICE, deviceId: device.id },
          id: device.id,
          name: device.name,
          kind: device.platform === DEVICE_PLATFORM.DARWIN ? MACHINE_KIND.MAC : MACHINE_KIND.HOST,
          online: device.lastSeenAt.getTime() >= now - MAC_PRESENCE.FRESH_MS,
        })),
      ...teammateMacs.map((mac) => ({
        runsOn: { machine: AGENT_MACHINE.DEVICE, deviceId: mac.deviceId },
        id: mac.deviceId,
        name: machineName(mac, [], undefined),
        kind: MACHINE_KIND.MAC,
        owner: mac.owner,
        online: true,
      })),
    ];
  });

const macToolsOf = (target: ConversationTarget) =>
  Effect.gen(function* () {
    const listed = yield* defaultMachinesOf(target);
    const owners = [...new Set(listed.map((machine) => machine.owner.userId))];
    const settings = new Map((yield* commandMachinesOf(owners)).map((row) => [row.id, row]));

    return listed.map((machine) => {
      const row = settings.get(machine.id);

      return {
        id: machine.id,
        name: machine.name,
        owner: machine.owner,
        online: machine.online,
        takesCommands: row !== undefined && row.commandMode !== null,
        commandMode: row?.commandMode ?? null,
        computer: computerUseOf(row?.computerUse ?? null),
      };
    });
  });

export function runAgentListMachines(
  { userId, organizationId }: Pick<Agent, "userId" | "organizationId">,
  target: ConversationTarget,
  input: UnparsedWireValue,
) {
  if (Result.isFailure(readAsked(input))) {
    return Effect.succeed(agentToolRejected(LIST_MACHINES_REFUSAL.UNREADABLE));
  }

  return orStoreRefusal(
    Effect.gen(function* () {
      const need = yield* macConnectNeedOf(target);

      const answer: WireRecord = {
        status: ACTION_RESULT_STATUS.ACCEPTED,
        runsOn: yield* runsOnOf(userId, yield* workspaceMacOffers(userId, organizationId)),
        macTools: yield* macToolsOf(target),
        ...Option.match(need, {
          onNone: () => undefined,
          onSome: ({ owner }) => ({ connectMac: { owner, words: macConnectWords(owner) } }),
        }),
      };

      return answer;
    }),
  );
}

export function runMemberListMachines(userId: string) {
  return orStoreRefusal(
    Effect.map(
      Effect.flatMap(teammateMacOffers(userId), (macs) => runsOnOf(userId, macs)),
      (runsOn): WireRecord => ({ status: ACTION_RESULT_STATUS.ACCEPTED, runsOn }),
    ),
  );
}
