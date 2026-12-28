import type { AgentTranscriptOlderAnswer } from "@repo/features/agent-view";
import { useCallback, useMemo, useState } from "react";

export type OlderAsk = (before: number) => Promise<AgentTranscriptOlderAnswer>;

type Paged = { readonly before?: number | undefined };

export interface PagedToStart<Read extends Paged> {
  readonly read: Read | undefined;
  readonly ask: OlderAsk;
}

function fromStart<Read extends Paged>(read: Read): Read {
  const { before: _before, ...rest } = read;

  // SAFETY: `before` is optional on every read passed here, so the read without it is still one.
  return rest as Read;
}

interface Start {
  readonly subject: string;
  readonly before: number;
}

export function usePagedToStart<Read extends Paged>(
  subject: string,
  held: Read | undefined,
  device: (() => Promise<{ readonly more: boolean }>) | undefined,
  service: OlderAsk,
): PagedToStart<Read> {
  const [start, setStart] = useState<Start | undefined>(undefined);
  const before = held?.before;
  const reached = device !== undefined && start?.subject === subject ? start : undefined;

  if (reached !== undefined && before !== undefined && before < reached.before)
    setStart({ subject, before });

  const whole = reached !== undefined && before !== undefined && before <= reached.before;

  const ask = useCallback(
    async (at: number): Promise<AgentTranscriptOlderAnswer> => {
      if (device === undefined) return service(at);
      const { more } = await device();

      if (!more) setStart({ subject, before: at });

      return { landed: more };
    },
    [device, service, subject],
  );

  const read = useMemo(() => (whole && held !== undefined ? fromStart(held) : held), [whole, held]);

  return { read, ask };
}
