export type AgentTreeTop<Agent> = {
  readonly agent: Agent;
  readonly nested: readonly AgentTreeTop<Agent>[];
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
};

export type AgentTreeFold = { readonly open: boolean; readonly onToggle: () => void };

export type RowLineage = { readonly rails: readonly boolean[]; readonly last: boolean };

export type AgentTreeLine<Agent> = {
  readonly agent: Agent;
  readonly depth: number;
  readonly fold: AgentTreeFold | undefined;
  readonly lineage: RowLineage | undefined;
};

function linesOf<Agent>(
  top: AgentTreeTop<Agent>,
  depth: number,
  lineage: RowLineage | undefined,
): readonly AgentTreeLine<Agent>[] {
  const { agent, nested, open } = top;

  if (nested.length === 0) return [{ agent, depth, fold: undefined, lineage }];

  const fold = { open, onToggle: () => top.onOpenChange(!open) };
  const head: AgentTreeLine<Agent> = { agent, depth, fold, lineage };

  if (!open) return [head];

  const rails = lineage === undefined ? [] : [...lineage.rails, !lineage.last];

  return [
    head,
    ...nested.flatMap((each, at) =>
      linesOf(each, depth + 1, { rails, last: at === nested.length - 1 }),
    ),
  ];
}

export function agentTreeLines<Agent>(
  tops: readonly AgentTreeTop<Agent>[],
): readonly AgentTreeLine<Agent>[] {
  return tops.flatMap((top) => linesOf(top, 0, undefined));
}
