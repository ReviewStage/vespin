import { chooseFailureNote } from "@repo/features/agent-refusal-words";
import type { SwitchReach } from "@repo/features/agent-runtime-models";
import type { AgentRuntime, AgentSummary } from "@repo/features/agent-wire";
import type { ModelChoice } from "@repo/features/models-wire";
import { useMemo, useRef, useState } from "react";
import type { AgentActAnswer } from "../act.js";

export type ChoiceWriter = (agentId: string, choice: ModelChoice) => Promise<AgentActAnswer>;

export interface AgentModelControl {
  choice: ModelChoice;
  activeModel?: string | undefined;
  note: string | undefined;
  choose: (next: ModelChoice) => void;
  runtime?: AgentRuntime | undefined;
  switchReach?: SwitchReach | undefined;
}

interface Held {
  agentId: string;
  note: string | undefined;
}

function fresh(agentId: string): Held {
  return { agentId, note: undefined };
}

export function useAgentModel(input: {
  agent:
    | Pick<AgentSummary, "id" | "model" | "effort" | "contextWindow" | "runtime" | "modelFallback">
    | undefined;
  choose: ChoiceWriter;
  switchReach: SwitchReach | undefined;
}): AgentModelControl | undefined {
  const { agent } = input;
  const agentId = agent?.id ?? "";
  const [held, setHeld] = useState<Held>(() => fresh(agentId));

  if (held.agentId !== agentId) setHeld(fresh(agentId));
  const latest = useRef(input);
  latest.current = input;
  const writes = useRef(0);

  const model = agent?.model;
  const effort = agent?.effort;
  const contextWindow = agent?.contextWindow;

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
    activeModel: agent.modelFallback?.activeModel,
    note: held.note,
    choose,
    runtime: agent.runtime,
    switchReach: input.switchReach,
  };
}
