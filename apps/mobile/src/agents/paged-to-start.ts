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

export function usePagedToStart<Read extends Paged>(
  subject: string,
  held: Read | undefined,
  device: (() => Promise<{ readonly more: boolean }>) | undefined,
  service: OlderAsk,
): PagedToStart<Read> {
  const [reached, setReached] = useState<string | undefined>(undefined);
  const whole = device !== undefined && reached === subject;

  const ask = useCallback(
    async (before: number): Promise<AgentTranscriptOlderAnswer> => {
      if (device === undefined) return service(before);
      const { more } = await device();

      if (!more) setReached(subject);

      return { landed: more };
    },
    [device, service, subject],
  );

  const read = useMemo(() => (whole && held !== undefined ? fromStart(held) : held), [whole, held]);

  return { read, ask };
}
