import { privateLinksIn, type QuotePlace } from "@repo/features/message-preview-wire";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import { CONFIRM_LOSS, ConfirmDialog, useConfirmDialog } from "@repo/ui";
import { confirmAsked, neverBusyAct } from "@repo/ui/confirm-state";
import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { confirmFailure } from "../failure-report.js";

const LINKED_SEND_WORDS = {
  TITLE: "Show the linked message?",
  BODY: "It comes from a chat or thread some readers here may not be able to open. Show message copies its author, time, and words into this message for everyone who reads it.",
  SHOW: "Show message",
  SHOWING: "Sending…",
  LINK_ONLY: "Only show link",
} as const;

type LinkedShown = boolean | undefined;

export interface LinkedSendAsk {
  readonly needed: (text: string) => boolean;
  readonly ask: () => Promise<LinkedShown>;
}

interface LinkedSendAsking {
  readonly linkAsk: LinkedSendAsk;
  readonly dialog: ReactNode;
}

export function useLinkedSendAsk(place: QuotePlace): LinkedSendAsking {
  const pending = useRef<((shown: LinkedShown) => void) | undefined>(undefined);
  const [standing, setStanding] = useState(false);

  const settle = useCallback((shown: LinkedShown) => {
    const resolve = pending.current;
    pending.current = undefined;
    setStanding(false);
    resolve?.(shown);
  }, []);

  const confirm = useConfirmDialog(
    { subject: standing, surfaceOpen: true },
    neverBusyAct(() => settle(true)),
    confirmFailure(FAILURE_SURFACE.AGENT_SEND),
  );

  const asked = confirmAsked(confirm.stage);

  const wasAsked = useRef(asked);

  useEffect(() => {
    const dismissed = wasAsked.current && !asked;
    wasAsked.current = asked;

    if (dismissed && standing) settle(undefined);
  }, [asked, standing, settle]);

  const linkAsk: LinkedSendAsk = {
    needed: (text) => privateLinksIn(text, place).length > 0,
    ask: () =>
      new Promise<LinkedShown>((resolve) => {
        pending.current?.(undefined);
        pending.current = resolve;
        setStanding(true);
        confirm.ask();
      }),
  };

  return {
    linkAsk,
    dialog: (
      <ConfirmDialog
        open
        confirm={confirm}
        other={{ verb: LINKED_SEND_WORDS.LINK_ONLY, onPress: () => settle(false) }}
        question={{
          title: LINKED_SEND_WORDS.TITLE,
          body: LINKED_SEND_WORDS.BODY,
          verb: LINKED_SEND_WORDS.SHOW,
          running: LINKED_SEND_WORDS.SHOWING,
          loss: CONFIRM_LOSS.AFFECTS_OTHERS,
          replayUnmasked: true,
        }}
      />
    ),
  };
}
