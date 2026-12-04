const MEDIA_READ_TRIES = 4;

const MEDIA_READ_PAUSE_MS = 2_000;

export interface MediaReadSeams {
  readonly read: (id: string) => Promise<string>;
  readonly landed: (id: string, source: string) => void;
  readonly failed: (id: string, cause: unknown, again: boolean) => void;
  readonly pause: (ms: number) => Promise<void>;
}

export interface MediaReads {
  readonly ask: (ids: readonly string[]) => void;
  readonly forget: (ids: readonly string[]) => void;
  readonly stop: () => void;
}

export function mediaReads(seams: MediaReadSeams): MediaReads {
  const asked = new Set<string>();
  let stopped = false;

  const tryRead = (id: string, tried: number) => {
    Promise.resolve()
      .then(() => seams.read(id))
      .then(
        (source) => {
          if (!stopped) seams.landed(id, source);
        },
        async (cause: unknown) => {
          if (stopped) return;
          const again = tried < MEDIA_READ_TRIES;
          seams.failed(id, cause, again);

          if (!again) {
            asked.delete(id);

            return;
          }

          await seams.pause(MEDIA_READ_PAUSE_MS);

          if (!stopped) tryRead(id, tried + 1);
        },
      );
  };

  return {
    ask: (ids) => {
      if (stopped) return;

      for (const id of ids) {
        if (asked.has(id)) continue;
        asked.add(id);
        tryRead(id, 1);
      }
    },
    forget: (ids) => {
      for (const id of ids) asked.delete(id);
    },
    stop: () => {
      stopped = true;
    },
  };
}
