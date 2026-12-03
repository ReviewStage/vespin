import { FAILURE_CONDITION, FAILURE_SURFACE } from "@repo/features/shown-failure";
import {
  type CopiedTranscript,
  type TranscriptCopy,
  type TranscriptUnread,
  transcriptMarkdown,
} from "@repo/features/transcript-copy";
import { STATUS_TONE } from "@repo/ui";
import { useCopyToast } from "../copy-feedback.js";
import { useToast } from "../toast.js";

const TRANSCRIPT_COPIED_NOTE = "Transcript copied";

const TRANSCRIPT_UNREAD_NOTE = "The transcript could not be copied. Try again.";

export type TranscriptRead = () => Promise<CopiedTranscript | TranscriptUnread | undefined>;

export type TranscriptCopier = (read: TranscriptRead) => (copy: TranscriptCopy) => void;

export function useTranscriptCopier(): TranscriptCopier {
  const copyWithToast = useCopyToast();
  const toast = useToast();

  const unread = (cause: unknown) =>
    toast({
      words: TRANSCRIPT_UNREAD_NOTE,
      tone: STATUS_TONE.DANGER,
      failure: { surface: FAILURE_SURFACE.TRANSCRIPT_COPY, cause },
      replayUnmasked: true,
    });

  return (read) => (copy) => {
    read().then((transcript) => {
      if (transcript === undefined) return unread(FAILURE_CONDITION.UNREAD);

      if ("unread" in transcript) return unread(transcript.unread);

      return copyWithToast(transcriptMarkdown(transcript, copy), TRANSCRIPT_COPIED_NOTE);
    }, unread);
  };
}
