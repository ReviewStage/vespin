export type AgentTreeTop<Agent> = {
  readonly agent: Agent;
  readonly nested: readonly Agent[];
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
};

export type AgentTreeFold = { readonly open: boolean; readonly onToggle: () => void };

export type AgentTreeLine<Agent> = {
  readonly agent: Agent;
  readonly depth: number;
  readonly fold: AgentTreeFold | undefined;
};

export function agentTreeLines<Agent>(
  tops: readonly AgentTreeTop<Agent>[],
): readonly AgentTreeLine<Agent>[] {
  return tops.flatMap((top) => {
    if (top.nested.length === 0) return [{ agent: top.agent, depth: 0, fold: undefined }];

    const head: AgentTreeLine<Agent> = {
      agent: top.agent,
      depth: 0,
      fold: { open: top.open, onToggle: () => top.onOpenChange(!top.open) },
    };

    if (!top.open) return [head];

    return [head, ...top.nested.map((agent) => ({ agent, depth: 1, fold: undefined }))];
  });
}
