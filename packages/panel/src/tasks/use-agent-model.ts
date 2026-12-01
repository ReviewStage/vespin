import { chooseFailureNote } from "@repo/features/agent-refusal-words";
import type { SwitchReach } from "@repo/features/agent-runtime-models";
import type { AgentRuntime, AgentSummary } from "@repo/features/agent-wire";
import type { ModelChoice } from "@repo/features/models-wire";
import { useMemo, useRef, useState } from "react";
import type { AgentActAnswer } from "../act.js";

/**
 * use-agent-model.ts -- the model chip under an agent's transcript as one control: the choice the chip shows, a change on its way, and why the last one did not take.
 *
 * A choice is sent to the service, which writes it on the agent's row for
 * its next step, and the host draws it on that row the moment it is asked
 * (`@repo/host`'s `task-list-collections.ts`), so the chip reads the
 * choice off the agent, and the runtime it runs on, which narrows what the
 * chip offers (`agent-runtime-models.ts`). A change the service refused is
 * taken back by the host, and why is said under the box until the next
 * change. An answer a later change overtook is let go. Another agent's tab
 * starts from nothing of this one's.
 */

/** How a change is sent: the agent and the choice, answered as the view hears it. */
export type ChoiceWriter = (agentId: string, choice: ModelChoice) => Promise<AgentActAnswer>;

/** Everything the chip draws and presses. */
export interface AgentModelControl {
  /** The choice the chip shows: the agent's. */
  choice: ModelChoice;
  /** Why the last change did not take, said under the box; nothing while none failed. */
  note: string | undefined;
  /** Changes the agent's model, effort, and context window for its next step. */
  choose: (next: ModelChoice) => void;
  /** The provider's own harness the agent runs on, which narrows what the chip offers; none on the retired runtime. */
  runtime?: AgentRuntime | undefined;
  /** What decides which other harnesses' models the chip offers too, a pick of one asking first and moving the agent to that harness (`EXPERIMENT.HARNESS_SWITCH`); none where it offers none, as for a teammate's agent. */
  switchReach?: SwitchReach | undefined;
}

interface Held {
  agentId: string;
  note: string | undefined;
}

function fresh(agentId: string): Held {
  return { agentId, note: undefined };
}

/** The model chip of an agent, or none while the agent is not read yet, as an Inbox item's may not be. */
export function useAgentModel(input: {
  agent: Pick<AgentSummary, "id" | "model" | "effort" | "contextWindow" | "runtime"> | undefined;
  choose: ChoiceWriter;
  /** What decides which other harnesses' models the chip offers, where the agent's workspace has the harness switch on and the reader started the agent; none otherwise. */
  switchReach: SwitchReach | undefined;
}): AgentModelControl | undefined {
  const { agent } = input;
  const agentId = agent?.id ?? "";
  const [held, setHeld] = useState<Held>(() => fresh(agentId));

  if (held.agentId !== agentId) setHeld(fresh(agentId));
  // Note that the writer is read through a ref, because the tab hands a new
  // closure on every render and an answer lands on whichever render is current.
  const latest = useRef(input);
  latest.current = input;
  /** How many changes have been sent, so an answer to an earlier one is told apart from the latest. */
  const writes = useRef(0);

  const model = agent?.model;
  const effort = agent?.effort;
  const contextWindow = agent?.contextWindow;

  // Note that the choice is the same object while what it names is, so the box drawn from it holds from write to write.
  const choice = useMemo(
    () =>
      model === undefined || effort === undefined
        ? undefined
        : { model, effort, ...(contextWindow === undefined ? undefined : { contextWindow }) },
    [model, effort, contextWindow],
  );

  if (agent === undefined || choice === undefined) return undefined;

  const choose = (next: ModelChoice) => {
    writes.current += 1;
    const write = writes.current;
    setHeld((was) => ({ ...was, note: undefined }));
    latest.current.choose(agent.id, next).then((answer) => {
      if (write !== writes.current || latest.current.agent?.id !== agent.id) return;
      setHeld((was) => ({
        ...was,
        note: "failure" in answer ? chooseFailureNote(answer.failure) : undefined,
      }));
    });
  };

  return {
    choice,
    note: held.note,
    choose,
    runtime: agent.runtime,
    switchReach: input.switchReach,
  };
}
