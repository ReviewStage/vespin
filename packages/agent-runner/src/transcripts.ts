import type { SessionKey, SessionStore, SessionStoreEntry } from "@anthropic-ai/claude-agent-sdk";
import type { WireValue } from "@repo/wire";
import { Effect, Redacted, Schema } from "effect";
import {
  RUNNER_TRANSCRIPTS,
  type RunnerTranscriptCall,
  RunnerTranscriptPageSchema,
  RunnerTranscriptSessionsSchema,
  RunnerTranscriptSubkeysSchema,
} from "./protocol.js";
import { SERVICE_BACKOFF, START_READ_RETRIES, transientStatus } from "./service-retry.js";

const TRANSCRIPT_TIMEOUT_MS = 90_000;

const decodePage = Schema.decodeUnknownSync(RunnerTranscriptPageSchema);
const decodeSessions = Schema.decodeUnknownSync(RunnerTranscriptSessionsSchema);
const decodeSubkeys = Schema.decodeUnknownSync(RunnerTranscriptSubkeysSchema);

class TranscriptRefused extends Error {
  constructor(readonly status: number) {
    super(`The transcript store answered ${status}`);
  }
}

function keyOf(key: SessionKey): SessionKey {
  const { projectKey, sessionId, subpath } = key;

  return subpath === undefined ? { projectKey, sessionId } : { projectKey, sessionId, subpath };
}

export interface TranscriptStore
  extends Required<
    Pick<SessionStore, "append" | "load" | "listSessions" | "delete" | "listSubkeys">
  > {
  readonly saved: (version: string, session: string) => Promise<void>;
}

export function transcriptStore(
  url: string,
  bearer: Redacted.Redacted,
  traceHeaders: Readonly<Record<string, string>>,
  options: { readonly fromLatestCompaction?: boolean } = {},
): TranscriptStore {
  const post = async (
    call: RunnerTranscriptCall,
    signal = AbortSignal.timeout(TRANSCRIPT_TIMEOUT_MS),
  ): Promise<WireValue> => {
    const response = await fetch(url, {
      method: "POST",
      headers: {
        ...traceHeaders,
        authorization: `Bearer ${Redacted.value(bearer)}`,
        "content-type": "application/json",
      },
      body: JSON.stringify(call),
      signal,
    });

    if (!response.ok) throw new TranscriptRefused(response.status);

    return response.json();
  };

  const retried = (call: RunnerTranscriptCall): Promise<WireValue> => {
    const signal = AbortSignal.timeout(TRANSCRIPT_TIMEOUT_MS);

    return Effect.runPromise(
      Effect.tryPromise({ try: () => post(call, signal), catch: (failure) => failure }).pipe(
        Effect.retry({
          schedule: SERVICE_BACKOFF,
          times: START_READ_RETRIES,
          while: (failure) =>
            failure instanceof TranscriptRefused
              ? transientStatus(failure.status)
              : failure instanceof TypeError,
        }),
      ),
    );
  };

  return {
    append: async (key, entries) => {
      await post({ call: RUNNER_TRANSCRIPTS.CALL.APPEND, key: keyOf(key), entries });
    },
    load: async (key) => {
      const entries: SessionStoreEntry[] = [];

      const fromLatestCompaction =
        options.fromLatestCompaction === true && key.subpath === undefined;

      let after: number | null = null;

      do {
        const page = decodePage(
          await retried({
            call: RUNNER_TRANSCRIPTS.CALL.LOAD_PAGE,
            key: keyOf(key),
            after,
            ...(fromLatestCompaction ? { fromLatestCompaction } : undefined),
          }),
        );

        for (const entry of page.entries) {
          // SAFETY: each entry is one the SDK appended through this store, carried back unchanged.
          entries.push(entry as SessionStoreEntry);
        }

        if (page.next !== null && after !== null && page.next <= after) {
          throw new Error("The transcript store answered a page that did not move on");
        }

        after = page.next;
      } while (after !== null);

      return entries.length > 0 ? entries : null;
    },
    listSessions: async (projectKey) => {
      const answer = decodeSessions(
        await post({ call: RUNNER_TRANSCRIPTS.CALL.LIST_SESSIONS, projectKey }),
      );

      return [...answer.sessions];
    },
    delete: async (key) => {
      await post({ call: RUNNER_TRANSCRIPTS.CALL.DELETE, key: keyOf(key) });
    },
    saved: async (version, session) => {
      await retried({
        call: RUNNER_TRANSCRIPTS.CALL.SAVED,
        key: { projectKey: RUNNER_TRANSCRIPTS.AGY_PROJECT, sessionId: version },
        session,
      });
    },
    listSubkeys: async (key) => {
      const answer = decodeSubkeys(
        await retried({
          call: RUNNER_TRANSCRIPTS.CALL.LIST_SUBKEYS,
          key: { projectKey: key.projectKey, sessionId: key.sessionId },
        }),
      );

      return [...answer.subkeys];
    },
  };
}
