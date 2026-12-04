// run-facts.tsx -- Who asked for an agent's run, where it runs, and whose plan pays, as RunFacts.
import { AGENT_MACHINE, type AgentSummary } from "@repo/features/agent-wire";
import { isThisMac, type ThisMac } from "@repo/features/machine-name";
import type { ModelProvider } from "@repo/features/models-wire";
import { RUN_FACT, type RunFact, type RunFactWord } from "@repo/ui";
import { ACTOR_KIND, type Actor, actorName, personActor } from "@repo/ui/actor-model";
import { GLYPH } from "@repo/ui/icons";
import { createContext, useContext } from "react";
import { ACTOR_SIZE, ActorMark } from "../actor-ref.js";
import { useThisMac } from "../machine-name.js";
import { useMemberDirectory } from "../member-directory.js";
import type { PayerParts } from "./agent-model.js";
import { PayerGlyph } from "./agent-payer.js";

const RUN_WORDS = {
  YOU: { said: "You" },
  ON: { said: "on " },
  ON_YOUR: { said: "on your " },
  IN_THE_CLOUD: { said: "in the cloud" },
  ON_THIS_MAC: { said: "on this Mac" },
  NAME_GAP: { said: " " },
} as const satisfies Record<string, RunFactWord>;

// Note that `actor` undefined is the reader, as `lineSender` answers for a line of their own.
export interface RunAsker {
  readonly actor: Actor | undefined;
}

export type AgentPlaceReading = Pick<AgentSummary, "machine" | "mac" | "startedBy">;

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
  const { actor } = asker;

  if (actor === undefined) {
    return { kind: RUN_FACT.ASKER, glyph: <GLYPH.PERSON />, words: [RUN_WORDS.YOU] };
  }

  return {
    kind: RUN_FACT.ASKER,
    glyph: <ActorMark actor={actor} size={ACTOR_SIZE.MARK} />,
    words: [{ name: actorName(actor) }],
  };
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
