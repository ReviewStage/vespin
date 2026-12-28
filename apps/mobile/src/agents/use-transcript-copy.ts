import type { AgentBrief } from "@repo/features/agent-wire";
import {
  agentTranscript,
  readWholeTranscript,
  type TranscriptCopy,
  transcriptMarkdown,
} from "@repo/features/transcript-copy";
import { ACT_KIND } from "@repo/host/acts";
import { BUZZ, buzz } from "@repo/ui-native";
import { setStringAsync } from "expo-clipboard";
import { useFocusEffect } from "expo-router/react-navigation";
import { useCallback, useRef, useState } from "react";
import { useHostActs } from "../host/host-provider.js";

const TRANSCRIPT_UNREAD = "The transcript could not be copied. Try again.";

export interface TranscriptCopying {
  readonly copy: (way: TranscriptCopy) => void;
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

  const copy = (way: TranscriptCopy) => {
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

        await setStringAsync(transcriptMarkdown(agentTranscript({ title, messages, brief }), way));
        buzz(BUZZ.LIGHT);
      })
      .catch(failed);
  };

  return {
    copy,
    note,
  };
}
