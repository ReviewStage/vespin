import type { AgentBrief } from "@repo/features/agent-wire";
import {
  agentTranscript,
  readWholeTranscript,
  type TranscriptCopy,
  transcriptMarkdown,
} from "@repo/features/transcript-copy";
import { ACT_KIND } from "@repo/host/acts";
import { BUZZ, buzz, shareWords } from "@repo/ui-native";
import { setStringAsync } from "expo-clipboard";
import { useFocusEffect } from "expo-router";
import { useCallback, useRef, useState } from "react";
import { useHostActs } from "../host/host-provider.js";

const TRANSCRIPT_UNREAD = "The transcript could not be copied. Try again.";

export interface TranscriptCopying {
  readonly copy: (way: TranscriptCopy) => void;
  readonly share: (way: TranscriptCopy) => void;
  readonly note: string | undefined;
}

export function useTranscriptCopy(
  agentId: string,
  title: string,
  brief: AgentBrief | undefined,
): TranscriptCopying {
  const acts = useHostActs();
  const [note, setNote] = useState<string | undefined>(undefined);
  const latest = useRef(0);

  const cancel = useCallback(() => {
    latest.current += 1;
  }, []);

  useFocusEffect(useCallback(() => cancel, [cancel]));

  const press = (way: TranscriptCopy, land: (words: string) => Promise<void> | void) => {
    latest.current += 1;
    const pressed = latest.current;
    const stands = () => pressed === latest.current;

    const failed = (cause: unknown) => {
      console.error(TRANSCRIPT_UNREAD, cause);

      if (stands()) setNote(TRANSCRIPT_UNREAD);
    };

    setNote(undefined);
    void readWholeTranscript((params) => acts[ACT_KIND.AGENTS_MESSAGES](params), { agentId })
      .then(async (messages) => {
        if (!stands()) return;

        if ("unread" in messages) {
          failed(messages.unread);

          return;
        }

        await land(transcriptMarkdown(agentTranscript({ title, messages, brief }), way));
      })
      .catch(failed);
  };

  return {
    copy: (way) =>
      press(way, async (words) => {
        await setStringAsync(words);
        buzz(BUZZ.SUCCESS);
      }),
    share: (way) => press(way, shareWords),
    note,
  };
}
