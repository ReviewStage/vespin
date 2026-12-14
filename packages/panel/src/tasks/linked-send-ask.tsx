import {
  type LinkedMessageKey,
  privateLinksIn,
  type QuotePlace,
} from "@repo/features/message-preview-wire";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import {
  CHOICE_LOOK,
  CHOICE_SELECT,
  ChoiceList,
  CONFIRM_LOSS,
  ConfirmDialog,
  TEXT_TONE,
  TEXT_VARIANT,
  Text,
  useConfirmDialog,
} from "@repo/ui";
import { confirmAsked, neverBusyAct } from "@repo/ui/confirm-state";
import { ReplayPrivate } from "@repo/ui/session-replay-marks";
import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { confirmFailure } from "../failure-report.js";
import { AsReadWithoutAccess } from "./message-preview-read.js";
import { TranscriptWords } from "./transcript-blocks.js";

export const LINKED_SEND_WORDS = {
  TITLE: "How should your message look?",
  LEGEND: "How your message looks",
  SEND: "Send",
  SENDING: "Sending…",
  SHOWN_LABEL: "With the message",
  SHOWN_REACH: "Everyone here sees a copy, even if they can't open where it came from.",
  LINK_ONLY_LABEL: "Link only",
  LINK_ONLY_REACH: "Only people who can open where it came from can read it.",
} as const;

const LINKED_SEND_CHOICE = {
  SHOWN: "shown",
  LINK_ONLY: "link-only",
} as const;

type LinkedSendChoice = (typeof LINKED_SEND_CHOICE)[keyof typeof LINKED_SEND_CHOICE];

type LinkedShown = boolean | undefined;

export interface LinkedSendAsk {
  readonly needed: (text: string) => boolean;
  readonly ask: (text: string) => Promise<LinkedShown>;
}

interface LinkedSendAsking {
  readonly linkAsk: LinkedSendAsk;
  readonly dialog: ReactNode;
}

interface Asked {
  readonly text: string;
  readonly withheld: readonly LinkedMessageKey[];
}

const NOTHING_ASKED: Asked = { text: "", withheld: [] };

function SentAs({
  asked,
  quoted,
  reach,
}: {
  asked: Asked;
  quoted: boolean;
  reach: string;
}): React.JSX.Element {
  return (
    <>
      <Text variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED}>
        {reach}
      </Text>
      <ReplayPrivate>
        <AsReadWithoutAccess withheld={asked.withheld} quoted={quoted}>
          <TranscriptWords text={asked.text} />
        </AsReadWithoutAccess>
      </ReplayPrivate>
    </>
  );
}

export function useLinkedSendAsk(place: QuotePlace): LinkedSendAsking {
  const pending = useRef<((shown: LinkedShown) => void) | undefined>(undefined);
  const [standing, setStanding] = useState(false);
  const [asked, setAsked] = useState<Asked>(NOTHING_ASKED);
  const [choice, setChoice] = useState<LinkedSendChoice>(LINKED_SEND_CHOICE.SHOWN);

  const settle = useCallback((shown: LinkedShown) => {
    const resolve = pending.current;
    pending.current = undefined;
    setStanding(false);
    resolve?.(shown);
  }, []);

  const confirm = useConfirmDialog(
    { subject: standing, surfaceOpen: true },
    neverBusyAct(() => settle(choice === LINKED_SEND_CHOICE.SHOWN)),
    confirmFailure(FAILURE_SURFACE.AGENT_SEND),
  );

  const open = confirmAsked(confirm.stage);

  const wasOpen = useRef(open);

  useEffect(() => {
    const dismissed = wasOpen.current && !open;
    wasOpen.current = open;

    if (dismissed && standing) settle(undefined);
  }, [open, standing, settle]);

  const linkAsk: LinkedSendAsk = {
    needed: (text) => privateLinksIn(text, place).length > 0,
    ask: (text) =>
      new Promise<LinkedShown>((resolve) => {
        pending.current?.(undefined);
        pending.current = resolve;
        setAsked({ text, withheld: privateLinksIn(text, place) });
        setChoice(LINKED_SEND_CHOICE.SHOWN);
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
        question={{
          title: LINKED_SEND_WORDS.TITLE,
          verb: LINKED_SEND_WORDS.SEND,
          running: LINKED_SEND_WORDS.SENDING,
          loss: CONFIRM_LOSS.AFFECTS_OTHERS,
          replayUnmasked: true,
        }}
      >
        <ChoiceList
          legend={LINKED_SEND_WORDS.LEGEND}
          look={CHOICE_LOOK.CARD}
          select={CHOICE_SELECT.ONE}
          value={[choice]}
          onChange={([picked]) => {
            if (picked !== undefined) setChoice(picked);
          }}
          options={[
            {
              value: LINKED_SEND_CHOICE.SHOWN,
              label: LINKED_SEND_WORDS.SHOWN_LABEL,
              below: <SentAs asked={asked} quoted reach={LINKED_SEND_WORDS.SHOWN_REACH} />,
            },
            {
              value: LINKED_SEND_CHOICE.LINK_ONLY,
              label: LINKED_SEND_WORDS.LINK_ONLY_LABEL,
              below: (
                <SentAs asked={asked} quoted={false} reach={LINKED_SEND_WORDS.LINK_ONLY_REACH} />
              ),
            },
          ]}
        />
      </ConfirmDialog>
    ),
  };
}
