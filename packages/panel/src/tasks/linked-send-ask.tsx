import { type AgentSummary, MANAGER_ROLE } from "@repo/features/agent-wire";
import {
  type MessageLinkTarget,
  privateLinksIn,
  privateLinkTargetsIn,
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
import { useQueryClient } from "@tanstack/react-query";
import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { confirmFailure } from "../failure-report.js";
import { useTaskListCollections } from "../task-list-collections.js";
import { QuotesAsSent, splitByReach } from "./message-preview-read.js";
import { TranscriptWords } from "./transcript-blocks.js";

export const LINKED_SEND_WORDS = {
  TITLE: "How should your message look?",
  LEGEND: "How your message looks",
  SEND: "Send",
  SENDING: "Sending…",
  SHOWN_LABEL: "With the message",
  SHOWN_REACH:
    "Everyone here sees who wrote it and a copy, even if they can't open where it came from.",
  LINK_ONLY_LABEL: "Link only",
  LINK_ONLY_REACH:
    "People who can open where it came from see who wrote it. Everyone else sees \u201cMessage\u201d.",
  UNREADABLE_ONE: "You can't open this one, so it goes as a link only:",
  UNREADABLE_MANY: "You can't open these, so they go as links only:",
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

function SentAs({
  text,
  place,
  quoted,
  reach,
}: {
  text: string;
  place: QuotePlace;
  quoted: boolean;
  reach: string;
}): React.JSX.Element {
  return (
    <>
      <Text variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED}>
        {reach}
      </Text>
      <ReplayPrivate>
        <QuotesAsSent text={text} place={place} quoted={quoted}>
          <TranscriptWords text={text} />
        </QuotesAsSent>
      </ReplayPrivate>
    </>
  );
}

function UnreadableNote({
  links,
}: {
  links: readonly MessageLinkTarget[];
}): React.JSX.Element | null {
  if (links.length === 0) return null;

  return (
    <>
      <Text variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED}>
        {links.length === 1 ? LINKED_SEND_WORDS.UNREADABLE_ONE : LINKED_SEND_WORDS.UNREADABLE_MANY}
      </Text>
      <ReplayPrivate>
        <TranscriptWords text={links.map(({ target }) => target).join("  ")} />
      </ReplayPrivate>
    </>
  );
}

interface Asked {
  readonly text: string;
  readonly unreadable: readonly MessageLinkTarget[];
}

const NOTHING_ASKED: Asked = { text: "", unreadable: [] };

type LinkedSendChat = Pick<AgentSummary, "managerRole"> | undefined;

function readByTheSenderAlone(chat: LinkedSendChat): boolean {
  return chat?.managerRole === MANAGER_ROLE.CHIEF_OF_STAFF;
}

export function useLinkedSendAsk(place: QuotePlace, chat: LinkedSendChat): LinkedSendAsking {
  const pending = useRef<((shown: LinkedShown) => void) | undefined>(undefined);
  const [standing, setStanding] = useState(false);
  const client = useQueryClient();
  const { agents } = useTaskListCollections();
  const [asked, setAsked] = useState<Asked>(NOTHING_ASKED);
  const [choice, setChoice] = useState<LinkedSendChoice>(LINKED_SEND_CHOICE.SHOWN);

  const settle = useCallback((shown: LinkedShown) => {
    const resolve = pending.current;
    pending.current = undefined;
    setStanding(false);
    resolve?.(shown);
  }, []);

  const confirm = useConfirmDialog(
    neverBusyAct(() => settle(choice === LINKED_SEND_CHOICE.SHOWN)),
    confirmFailure(FAILURE_SURFACE.AGENT_SEND),
    { subject: standing },
  );

  const open = confirmAsked(confirm.stage);

  const wasOpen = useRef(open);

  useEffect(() => {
    const dismissed = wasOpen.current && !open;
    wasOpen.current = open;

    if (dismissed && standing) settle(undefined);
  }, [open, standing, settle]);

  const attempt = useRef(0);

  useEffect(
    () => () => {
      attempt.current += 1;
      pending.current?.(undefined);
      pending.current = undefined;
    },
    [],
  );

  const linkAsk: LinkedSendAsk = {
    needed: (text) => privateLinksIn(text, place).length > 0,
    ask: async (text) => {
      attempt.current += 1;
      const mine = attempt.current;
      pending.current?.(undefined);
      pending.current = undefined;

      const { readable, unreadable } = await splitByReach(
        client,
        privateLinkTargetsIn(text, place),
        (agentId) => agents.get(agentId),
      );

      if (mine !== attempt.current) return undefined;

      if (readable.length === 0) return false;

      if (readByTheSenderAlone(chat)) return true;

      return new Promise<LinkedShown>((resolve) => {
        pending.current?.(undefined);
        pending.current = resolve;
        setAsked({ text, unreadable });
        setChoice(LINKED_SEND_CHOICE.SHOWN);
        setStanding(true);
        confirm.ask();
      });
    },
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
              below: (
                <SentAs
                  text={asked.text}
                  place={place}
                  quoted
                  reach={LINKED_SEND_WORDS.SHOWN_REACH}
                />
              ),
            },
            {
              value: LINKED_SEND_CHOICE.LINK_ONLY,
              label: LINKED_SEND_WORDS.LINK_ONLY_LABEL,
              below: (
                <SentAs
                  text={asked.text}
                  place={place}
                  quoted={false}
                  reach={LINKED_SEND_WORDS.LINK_ONLY_REACH}
                />
              ),
            },
          ]}
        />
        <UnreadableNote links={asked.unreadable} />
      </ConfirmDialog>
    ),
  };
}
