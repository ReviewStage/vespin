// run-facts.tsx -- Who asked for an agent's run, where it runs, and whose plan pays, as RunFacts.
import { AGENT_MACHINE, type AgentPayer, type AgentSummary } from "@repo/features/agent-wire";
import { AUTOMATION_FIRING, type AutomationRunSummary } from "@repo/features/automation-wire";
import { isThisMac, type ThisMac } from "@repo/features/machine-name";
import type { ModelProvider } from "@repo/features/models-wire";
import type { FormerMember, WorkspaceMember } from "@repo/features/workspace-wire";
import { RUN_FACT, type RunFact, type RunFactWord } from "@repo/ui";
import { ACTOR_KIND, type Actor, actorName, memberActor, personActor } from "@repo/ui/actor-model";
import { GLYPH } from "@repo/ui/icons";
import { createContext, useContext } from "react";
import { ACTOR_SIZE, ActorMark } from "../actor-ref.js";
import { useAutomation } from "../automation-directory.js";
import { useThisMac } from "../machine-name.js";
import { useMemberDirectory } from "../member-directory.js";
import { agentPayerParts, type PayerParts, providerOf } from "./agent-model.js";
import { PayerGlyph } from "./agent-payer.js";

const RUN_WORDS = {
  YOU: { said: "You" },
  ON: { said: "on " },
  ON_YOUR: { said: "on your " },
  IN_THE_CLOUD: { said: "in the cloud" },
  ON_THIS_MAC: { said: "on this Mac" },
  NAME_GAP: { said: " " },
  VIA: { said: ", via " },
  RAN_BY: { said: ", run by " },
  RAN_BY_YOU: { said: ", run by you" },
} as const satisfies Record<string, RunFactWord>;

// Note that `actor` undefined is the reader, as `lineSender` answers for a line of their own, and `via` is the agent that relayed the ask for them.
export interface RunAsker {
  readonly actor: Actor | undefined;
  readonly via?: Actor | undefined;
}

export type AgentPlaceReading = Pick<AgentSummary, "machine" | "mac" | "startedBy">;

export type AgentRunReading = AgentPlaceReading & Pick<AgentSummary, "payer" | "model">;

export interface RunMachine {
  readonly id: string;
  readonly name: string;
  readonly owner: Actor | undefined;
}

const TurnAskerContext = createContext<RunAsker | undefined>(undefined);

function firstName(name: string): string {
  return name.trim().split(/\s+/u)[0]?.toLowerCase() ?? "";
}

// Note that we name the owner before a machine only where its own name leaves them out, because a Mac is often already named for its owner ("Dean's MacBook Pro").
function namesOwner(machine: string, owner: Actor): boolean {
  if (owner.kind !== ACTOR_KIND.PERSON) return true;
  const first = firstName(owner.name);

  return first !== "" && machine.toLowerCase().includes(first);
}

function ownerWord(owner: Actor): RunFactWord {
  return { name: actorName(owner, { sentence: true, possessive: true }) };
}

export const TurnAskerProvider = TurnAskerContext.Provider;

export function useTurnAsker(): RunAsker | undefined {
  return useContext(TurnAskerContext);
}

function machineWords(
  machine: { readonly id: string; readonly name: string },
  owner: Actor | undefined,
  thisMac: ThisMac,
): readonly RunFactWord[] {
  if (isThisMac({ deviceId: machine.id, name: machine.name }, thisMac)) {
    return [RUN_WORDS.ON_THIS_MAC];
  }

  if (owner === undefined || namesOwner(machine.name, owner)) {
    return [RUN_WORDS.ON, { name: machine.name }];
  }

  return [RUN_WORDS.ON, ownerWord(owner), RUN_WORDS.NAME_GAP, { name: machine.name }];
}

export function askerFact(asker: RunAsker): RunFact {
  const { actor, via } = asker;

  const relay: readonly RunFactWord[] =
    via === undefined ? [] : [RUN_WORDS.VIA, { name: actorName(via) }];

  if (actor === undefined) {
    return { kind: RUN_FACT.ASKER, glyph: <GLYPH.PERSON />, words: [RUN_WORDS.YOU, ...relay] };
  }

  return {
    kind: RUN_FACT.ASKER,
    glyph: <ActorMark actor={actor} size={ACTOR_SIZE.MARK} />,
    words: [{ name: actorName(actor) }, ...relay],
  };
}

// Note that the service acts for an agent's line as the member the line carries, the sending agent's own turn's asker, else as that agent's starter (`turnAsker`), so a line an agent sent reads as that member's ask, relayed by the agent.
export function relayedAsker(
  sender: Actor | undefined,
  actsFor: { readonly userId: string; readonly name: string } | undefined,
  directory: {
    readonly members: readonly WorkspaceMember[] | undefined;
    readonly readerId: string | undefined;
    readonly former: readonly FormerMember[] | undefined;
  },
): RunAsker {
  if (sender?.kind !== ACTOR_KIND.AGENT || actsFor === undefined) return { actor: sender };

  const person = personActor(actsFor, directory.members, directory.readerId, directory.former);
  const you = person.kind === ACTOR_KIND.PERSON && person.you;

  return { actor: you ? undefined : person, via: sender };
}

/** What a settled turn's card says of it: who asked for it, and whose plan paid, as the turn recorded it. */
export function turnFacts(
  asker: RunAsker | undefined,
  record: { readonly payer?: AgentPayer | undefined; readonly model?: string | undefined },
  owner: Actor | undefined,
): readonly RunFact[] {
  const provider = record.model === undefined ? undefined : providerOf(record.model);
  const parts = agentPayerParts(record.payer, provider, undefined);

  return [
    ...(asker === undefined ? [] : [askerFact(asker)]),
    ...(parts === undefined ? [] : [payerFact(parts, provider, owner)]),
  ];
}

export function payerFact(
  parts: PayerParts,
  provider: ModelProvider | undefined,
  owner: Actor | undefined,
): RunFact {
  const plan: RunFactWord = parts.masked ? { name: parts.words } : { said: parts.words };

  const words: readonly RunFactWord[] = !parts.owned
    ? [RUN_WORDS.ON, plan]
    : owner === undefined
      ? [RUN_WORDS.ON_YOUR, plan]
      : [RUN_WORDS.ON, ownerWord(owner), RUN_WORDS.NAME_GAP, plan];

  return {
    kind: RUN_FACT.PAYER,
    glyph: <PayerGlyph mark={parts.mark} provider={provider} />,
    words,
  };
}

export function useMachineFact(machine: RunMachine | undefined): RunFact | undefined {
  const thisMac = useThisMac();

  if (machine === undefined) return undefined;

  return {
    kind: RUN_FACT.PLACE,
    glyph: <GLYPH.DESKTOP />,
    words: machineWords(machine, machine.owner, thisMac),
  };
}

export function useAgentPlaceFact(place: AgentPlaceReading | undefined): RunFact | undefined {
  const { members, readerId, former } = useMemberDirectory();
  const mac = place?.machine === AGENT_MACHINE.DEVICE ? place.mac : undefined;

  const owner =
    place?.startedBy === undefined
      ? undefined
      : personActor(place.startedBy, members, readerId, former);

  const onMachine = useMachineFact(
    mac === undefined ? undefined : { id: mac.deviceId ?? mac.name, name: mac.name, owner },
  );

  if (place === undefined) return undefined;

  if (place.machine !== AGENT_MACHINE.DEVICE) {
    return { kind: RUN_FACT.PLACE, glyph: <GLYPH.CLOUD />, words: [RUN_WORDS.IN_THE_CLOUD] };
  }

  return onMachine;
}

/** Where an agent runs and whose plan its newest launch is paid from, as its hover card says them. */
export function useAgentRunFacts(agent: AgentRunReading): readonly RunFact[] {
  const { members, readerId, former } = useMemberDirectory();
  const place = useAgentPlaceFact(agent);
  const provider = providerOf(agent.model);
  const parts = agentPayerParts(agent.payer, provider, undefined);

  const owner =
    agent.startedBy === undefined
      ? undefined
      : personActor(agent.startedBy, members, readerId, former);

  return [
    ...(place === undefined ? [] : [place]),
    ...(parts === undefined ? [] : [payerFact(parts, provider, owner)]),
  ];
}

/** A member of the workspace, or one who has left it, by id, as the directory names them; none it names. */
function usePersonById(userId: string | undefined): Actor | undefined {
  const { members, readerId, former } = useMemberDirectory();

  if (userId === undefined) return undefined;
  const member = members?.find((one) => one.userId === userId);

  if (member !== undefined) return memberActor(member, readerId);
  const left = former?.find((one) => one.userId === userId);

  return left === undefined ? undefined : personActor(left, members, readerId, former);
}

function asAsker(actor: Actor): RunAsker {
  return { actor: actor.kind === ACTOR_KIND.PERSON && actor.you ? undefined : actor };
}

/** Who asked for an automation's run: its creator, whom the service runs it as (`turnAsker`), and the member who ran it by hand where that is someone else. */
export function useRunAskerFact(
  run: Pick<AutomationRunSummary, "firing">,
  automationId: string | undefined,
  creatorId: string | undefined,
): RunFact | undefined {
  const known = useAutomation(automationId)?.automation.creatorId;
  const ownerId = creatorId ?? known;
  const { firing } = run;
  const ranById = firing.kind === AUTOMATION_FIRING.MANUAL ? firing.userId : undefined;
  const creator = usePersonById(ownerId);
  const ranBy = usePersonById(ranById === ownerId ? undefined : ranById);

  if (creator === undefined) return undefined;
  const fact = askerFact(asAsker(creator));

  if (ranBy === undefined) return fact;
  const { actor } = asAsker(ranBy);

  const ranByWords: readonly RunFactWord[] =
    actor === undefined ? [RUN_WORDS.RAN_BY_YOU] : [RUN_WORDS.RAN_BY, { name: actorName(actor) }];

  return { ...fact, words: [...fact.words, ...ranByWords] };
}
