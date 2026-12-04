export interface SentPictures<Sent> {
  readonly get: (lineId: string) => Sent | undefined;
  readonly set: (lineId: string, sent: Sent) => void;
  readonly delete: (lineId: string) => void;
  readonly letGo: (
    agentId: string,
    lineId: string,
    drawn: readonly { readonly id: string }[] | undefined,
  ) => void;
  readonly left: (agentId: string) => void;
  readonly drawn: (agentId: string, drawn: readonly { readonly id: string }[]) => void;
  readonly clear: () => void;
}

export function sentPictures<Sent>(): SentPictures<Sent> {
  const held = new Map<string, Sent>();
  const going = new Map<string, string>();
  const seen = new Set<string>();

  const forget = (lineId: string) => {
    going.delete(lineId);
    seen.delete(lineId);
    held.delete(lineId);
  };

  const letGoUndrawn = (agentId: string, drawn: readonly { readonly id: string }[]) => {
    const ids = new Set(drawn.map((line) => line.id));

    for (const lineId of ids) if (held.has(lineId)) seen.add(lineId);

    for (const [lineId, owner] of going)
      if (owner === agentId && !ids.has(lineId) && seen.has(lineId)) forget(lineId);
  };

  return {
    get: (lineId) => held.get(lineId),
    set: (lineId, sent) => {
      held.set(lineId, sent);
    },
    delete: (lineId) => {
      held.delete(lineId);
      seen.delete(lineId);
    },
    letGo: (agentId, lineId, drawn) => {
      going.set(lineId, agentId);

      if (drawn === undefined) forget(lineId);
      else letGoUndrawn(agentId, drawn);
    },
    left: (agentId) => {
      for (const [lineId, owner] of going) if (owner === agentId) forget(lineId);
    },
    drawn: letGoUndrawn,
    clear: () => {
      held.clear();
      going.clear();
      seen.clear();
    },
  };
}
