import { listAgentFollowers } from "@repo/database/models/agent-follower-store";
import { MACHINE_LISTENER_FRESH_MS } from "@repo/database/models/device-store";
import {
  type CommandMachine,
  commandMachinesOf,
  type MachineRouting,
  machineRoutingOf,
} from "@repo/database/models/machine-command-store";
import { listTaskFollowers } from "@repo/database/models/task-follower-store";
import type { TaskStoreEffect } from "@repo/database/models/task-store";
import { turnAsker } from "@repo/database/models/turn-asker";
import { readAccountNames } from "@repo/database/models/workspace-store";
import type { ConversationTarget } from "@repo/database/models/writer";
import { DEVICE_PLATFORM, type DevicePlatform } from "@repo/features/device-agent-wire";
import {
  MACHINE_COMMAND_KIND,
  MACHINE_COMMAND_MODE,
  MACHINE_UNREACHED,
  type MachineCommandKind,
  type MachineUnreached,
} from "@repo/features/machine-command-wire";
import { cleanMachineName } from "@repo/features/machine-name";
import { MACHINE_REFUSAL_NEXT } from "@repo/features/machine-refusal-words";
import { PRODUCT_NAME } from "@repo/features/product-name";
import { Clock, Duration, Effect, Option } from "effect";

export const ONLINE_WITHIN = Duration.millis(MACHINE_LISTENER_FRESH_MS);

export const MACHINE_ROUTE = {
  MACHINE: "machine",
  ACCOUNT: "account",
  REFUSED: "refused",
} as const;

export type MachinePerson = { readonly userId: string; readonly name: string };

export type RoutedMachine = {
  readonly id: string;
  readonly name: string;
  readonly owner: MachinePerson;
};

export type MacConnectNeed = { readonly owner: MachinePerson };

export type MachineRoute =
  | { readonly kind: typeof MACHINE_ROUTE.MACHINE; readonly machine: RoutedMachine }
  | { readonly kind: typeof MACHINE_ROUTE.ACCOUNT; readonly userId: string }
  | {
      readonly kind: typeof MACHINE_ROUTE.REFUSED;
      readonly reason: string;
      readonly why: MachineUnreached;
      readonly others: readonly RoutedMachine[];
      readonly machine?: RoutedMachine;
      readonly owner?: MachinePerson;
    };

interface Candidate extends CommandMachine {
  readonly lets: boolean;
  readonly online: boolean;
}

export type ListedMachine = RoutedMachine & {
  readonly platform: DevicePlatform;
  readonly lets: boolean;
  readonly online: boolean;
};

interface Person {
  readonly userId: string;
  readonly lets: boolean;
}

function followersOf(routing: MachineRouting) {
  const { userId, taskId, workspaceId, managerId } = routing;
  const none = (): readonly { readonly userId: string; readonly machines: boolean }[] => [];

  if (taskId !== null && workspaceId !== null) {
    return Effect.map(listTaskFollowers(userId, taskId), Option.getOrElse(none));
  }

  if (managerId !== null) {
    return Effect.map(listAgentFollowers(userId, managerId), Option.getOrElse(none));
  }

  return Effect.succeed(none());
}

function peopleOf(routing: MachineRouting) {
  return Effect.gen(function* () {
    const owner: Person = { userId: routing.userId, lets: true };
    const followers = yield* followersOf(routing);

    const people: Person[] = [owner];

    for (const follower of followers) {
      if (follower.userId !== owner.userId) {
        people.push({ userId: follower.userId, lets: follower.machines });
      }
    }

    const starter = routing.starterId;

    if (
      routing.deviceId !== null &&
      starter !== null &&
      !people.some((person) => person.userId === starter)
    ) {
      people.push({ userId: starter, lets: false });
    }

    return people;
  });
}

function machinesOfPeople(people: readonly Person[]) {
  return Effect.gen(function* () {
    const lets = new Map(people.map((person) => [person.userId, person.lets]));
    const machines = yield* commandMachinesOf(people.map((person) => person.userId));
    const since = (yield* Clock.currentTimeMillis) - Duration.toMillis(ONLINE_WITHIN);

    const candidates: readonly Candidate[] = machines.map((machine) => ({
      ...machine,
      lets: lets.get(machine.userId) === true,
      online: machine.seenAt !== null && machine.seenAt.getTime() >= since,
    }));

    return candidates;
  });
}

function candidatesOf(routing: MachineRouting) {
  return Effect.map(Effect.flatMap(peopleOf(routing), machinesOfPeople), (candidates) =>
    candidates.map((machine) =>
      machine.id === routing.deviceId ? { ...machine, lets: true } : machine,
    ),
  );
}

function routed(machine: CommandMachine): RoutedMachine {
  return {
    id: machine.id,
    name: machine.name,
    owner: { userId: machine.userId, name: machine.ownerName },
  };
}

function listed(machine: CommandMachine): string {
  return `${machine.name} (${machine.ownerName}), id "${machine.id}"`;
}

function othersThan(reachable: readonly CommandMachine[], refused?: CommandMachine) {
  return reachable.filter((machine) => machine.id !== refused?.id);
}

function othersWords(rest: readonly CommandMachine[]): string {
  if (rest.length === 0) return " No other machine can take it now.";

  return ` It can go to ${rest.map(listed).join("; ")}: pass one's id in \`machine\`, or a member can make one this agent's machine from its composer or this call's card.`;
}

function refusal(
  why: { readonly code: MachineUnreached; readonly words: string },
  reachable: readonly CommandMachine[],
  refused?: CommandMachine,
): Extract<MachineRoute, { readonly kind: typeof MACHINE_ROUTE.REFUSED }> {
  const rest = othersThan(reachable, refused);

  return {
    kind: MACHINE_ROUTE.REFUSED,
    reason: `${why.words}${othersWords(rest)}`,
    why: why.code,
    others: rest.map(routed),
    ...(refused === undefined ? undefined : { machine: routed(refused) }),
  };
}

function noCommandsWords(names: readonly string[]): string {
  const [only] = names;

  return names.length === 1 && only !== undefined
    ? `Not run: ${only} runs agents but takes no commands. Start an agent on it instead.`
    : `Not run: ${names.join(", ")} run agents but take no commands. Start an agent on one instead.`;
}

function whyNot(
  machine: Candidate,
  kind: MachineCommandKind,
): { readonly code: MachineUnreached; readonly words: string } | undefined {
  if (!machine.lets) {
    return {
      code: MACHINE_UNREACHED.NOT_LET,
      words: `Not run: ${machine.ownerName} doesn't let this task's or Manager's agents use their machines. ${MACHINE_REFUSAL_NEXT.SETTING}`,
    };
  }

  if (machine.commandMode === null) {
    return {
      code: MACHINE_UNREACHED.NO_COMMANDS,
      words: noCommandsWords([machine.name]),
    };
  }

  if (!machine.online) {
    return {
      code: MACHINE_UNREACHED.OFFLINE,
      words: `Not run: ${machine.name} is offline, or ${PRODUCT_NAME} isn't running on it. ${MACHINE_REFUSAL_NEXT.LATER}`,
    };
  }

  if (kind === MACHINE_COMMAND_KIND.SHELL && machine.commandMode === MACHINE_COMMAND_MODE.NEVER) {
    return {
      code: MACHINE_UNREACHED.COMMANDS_NEVER,
      words: `Not run: ${machine.name} doesn't let agents run commands (its Settings › This Mac is set to Never). ${MACHINE_REFUSAL_NEXT.SETTING}`,
    };
  }

  if (kind === MACHINE_COMMAND_KIND.COMPUTER && machine.computerUse === false) {
    return {
      code: MACHINE_UNREACHED.APPS_OFF,
      words: `Not run: ${machine.name} doesn't let agents use its apps (Let agents use its apps is off for it in Settings › Your machines). ${MACHINE_REFUSAL_NEXT.SETTING}`,
    };
  }

  return undefined;
}

function namedCandidates(candidates: readonly Candidate[], machine: string): readonly Candidate[] {
  const usable = candidates.filter((candidate) => candidate.lets);
  const byId = usable.filter((candidate) => candidate.id === machine);

  if (byId.length > 0) return byId;
  const wanted = cleanMachineName(machine).toLowerCase();

  return usable.filter((candidate) => cleanMachineName(candidate.name).toLowerCase() === wanted);
}

function unknownMachineWords(machine: string, matched: number): string {
  const named = JSON.stringify(machine);

  const why =
    matched === 0
      ? `no machine this agent may use has the id or name ${named}`
      : `${matched} machines this agent may use are named ${named}, so name the one you mean by its id`;

  return `Not run: ${why}. Leave \`machine\` out to send it where your calls go by default.`;
}

function noMacWords(owner: MachinePerson): string {
  return `Not run: ${macConnectWords(owner)} Carry on with what you can do without it, and try again once they say it's connected.`;
}

function needOf(
  routing: MachineRouting,
  candidates: readonly Candidate[],
  accountListening: (userId: string) => TaskStoreEffect<boolean>,
): TaskStoreEffect<Option.Option<MacConnectNeed>> {
  return Effect.gen(function* () {
    const { userId } = routing;

    const hasMac = candidates.some(
      (machine) => machine.userId === userId && machine.platform === DEVICE_PLATFORM.DARWIN,
    );

    if (hasMac || (yield* accountListening(userId))) return Option.none();
    const name = (yield* readAccountNames([userId])).get(userId);

    return name === undefined ? Option.none() : Option.some({ owner: { userId, name } });
  });
}

export function macConnectWords(owner: MachinePerson): string {
  return `${owner.name} has no Mac connected to ${PRODUCT_NAME}. This conversation now shows them a card to get the Mac app, so don't explain how to install it.`;
}

export function macConnectNeedOf(
  target: ConversationTarget,
  accountListening: (userId: string) => TaskStoreEffect<boolean>,
): TaskStoreEffect<Option.Option<MacConnectNeed>> {
  return Effect.gen(function* () {
    const routing = yield* machineRoutingOf(target);

    return yield* needOf(routing, yield* candidatesOf(routing), accountListening);
  });
}

export interface RouteAsk {
  readonly kind: MachineCommandKind;
  readonly machine?: string | undefined;
  readonly accountListening: (userId: string) => TaskStoreEffect<boolean>;
  readonly noMachine: string;
}

export function routeOf(
  target: ConversationTarget,
  { kind, machine: asked, accountListening, noMachine }: RouteAsk,
): TaskStoreEffect<MachineRoute> {
  return Effect.gen(function* () {
    const routing = yield* machineRoutingOf(target);
    const candidates = yield* candidatesOf(routing);
    const ownerListening = yield* Effect.cached(accountListening(routing.userId));
    const whyNotHere = (machine: Candidate) => whyNot(machine, kind);
    const reachable = candidates.filter((machine) => whyNotHere(machine) === undefined);

    const to = (machine: Candidate): MachineRoute => {
      const why = whyNotHere(machine);

      return why === undefined
        ? { kind: MACHINE_ROUTE.MACHINE, machine: routed(machine) }
        : refusal(why, reachable, machine);
    };

    if (asked !== undefined) {
      const named = namedCandidates(candidates, asked);
      const [only] = named;

      if (only !== undefined && named.length === 1) return to(only);

      return refusal(
        {
          code: MACHINE_UNREACHED.UNKNOWN_MACHINE,
          words: unknownMachineWords(asked, named.length),
        },
        reachable,
      );
    }

    if (routing.targetDeviceId !== null) {
      const picked = candidates.find((machine) => machine.id === routing.targetDeviceId);

      if (picked !== undefined) return to(picked);

      return refusal(
        {
          code: MACHINE_UNREACHED.DEFAULT_GONE,
          words: `Not run: this agent's default machine was removed, or its owner no longer lets this task's or Manager's agents use it. ${MACHINE_REFUSAL_NEXT.WITHOUT}`,
        },
        reachable,
      );
    }

    const own = candidates.find((candidate) => candidate.id === routing.deviceId);

    const ownTakes =
      own !== undefined &&
      own.online &&
      whyNotHere(own) === undefined &&
      (kind !== MACHINE_COMMAND_KIND.COMPUTER || own.platform === DEVICE_PLATFORM.DARWIN);

    if (own !== undefined && ownTakes) return to(own);

    if (routing.managerId !== null) {
      const asker = yield* turnAsker(target);

      const askersDefault = candidates.find(
        (machine) => machine.userId === asker && machine.isDefault && machine.lets,
      );

      if (asker !== routing.userId && askersDefault !== undefined) return to(askersDefault);
    }

    const ownersDefault = candidates.find(
      (machine) => machine.userId === routing.userId && machine.isDefault,
    );

    if (ownersDefault !== undefined && whyNotHere(ownersDefault) === undefined) {
      return to(ownersDefault);
    }

    const ownersOnline = candidates.some(
      (machine) => machine.userId === routing.userId && machine.online,
    );

    if (!ownersOnline && (yield* ownerListening)) {
      return { kind: MACHINE_ROUTE.ACCOUNT, userId: routing.userId };
    }

    if (ownersDefault !== undefined) return to(ownersDefault);

    const owners = candidates.filter((machine) => machine.userId === routing.userId);

    if (owners.length > 0 && owners.every((machine) => machine.commandMode === null)) {
      const words = noCommandsWords(owners.map((machine) => machine.name));

      return refusal({ code: MACHINE_UNREACHED.NO_COMMANDS, words }, reachable);
    }

    const need = yield* needOf(routing, candidates, () => ownerListening);

    if (Option.isSome(need)) {
      const { owner } = need.value;
      const words = noMacWords(owner);

      return { ...refusal({ code: MACHINE_UNREACHED.NO_MAC, words }, reachable), owner };
    }

    return refusal({ code: MACHINE_UNREACHED.NO_MACHINE, words: noMachine }, reachable);
  });
}

function listedOf(machine: Candidate): ListedMachine {
  return {
    ...routed(machine),
    platform: machine.platform,
    lets: machine.lets,
    online: machine.online,
  };
}

export function defaultMachinesOf(
  target: ConversationTarget,
): TaskStoreEffect<readonly ListedMachine[]> {
  return Effect.gen(function* () {
    const candidates = yield* candidatesOf(yield* machineRoutingOf(target));

    return candidates.filter((machine) => machine.lets).map(listedOf);
  });
}

export function followerMachinesOf(
  userId: string,
  taskId: string,
): TaskStoreEffect<readonly ListedMachine[]> {
  return Effect.gen(function* () {
    const followers = yield* listTaskFollowers(userId, taskId);

    if (Option.isNone(followers)) return [];

    const people = followers.value.map((follower) => ({
      userId: follower.userId,
      lets: follower.machines,
    }));

    return (yield* machinesOfPeople(people)).map(listedOf);
  });
}
