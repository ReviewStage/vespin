import { REWIND_WORDS } from "@repo/features/agent-rewind-model";
import { AGENT_STATUS } from "@repo/features/agent-wire";
import type { InboxDraft } from "@repo/features/inbox-draft";
import { type AnswerEdit, answerEdited, answerEditSaves } from "@repo/features/inbox-settled-asks";
import type { InboxAnswers } from "@repo/features/inbox-wire";
import { withEditPress } from "@repo/features/manager-chat-live";
import { CHAT_EDIT_WORDS } from "@repo/features/manager-chat-view";
import { FAILURE_SURFACE, failureAboutOf } from "@repo/features/shown-failure";
import { ACT_KIND } from "@repo/host/acts";
import { BUTTON_VARIANT, Button, STATUS_TONE } from "@repo/ui";
import { ReplayUnmask } from "@repo/ui/session-replay-marks";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useCallback, useMemo, useRef, useState } from "react";
import { pressMutation } from "../act-mutations.js";
import {
  DRAFT_PLACE,
  type EditPlace,
  EMPTY_DRAFT,
  useDraft,
  useDraftWriter,
} from "../composer-drafts.js";
import { showToast } from "../toast.js";
import { drawAhead } from "../use-app-state.js";
import { AgentComposer, type ComposerWords } from "./agent-composer.js";
import { useHandedWords } from "./box-words.js";
import { AskControls, DraftQuestion, sendFromPane } from "./inbox-ask-controls.js";
import { InboxPictures } from "./inbox-pictures.js";
import { useChatAsks } from "./manager-chat-ask.js";
import { withChatMessagesDrawn } from "./manager-chat-drawn.js";
import type { HeldUpdate } from "./refused-send.js";
import type { SkillSource } from "./skill-picker.js";
import type { AgentComposerControl } from "./use-agent-composer.js";

export interface ChatEdit {
  readonly editing: string | undefined;
  readonly box: ChatEditBox;
  readonly onOpen: (messageId: string) => void;
  readonly onClose: () => void;
  readonly onSave: (messageId: string, text: string, was: string, answers?: InboxAnswers) => void;
}

export function useChatEdit(box: ChatEditBox): ChatEdit {
  const { agentId } = box;
  const client = useQueryClient();
  const { mutateAsync: edit } = useMutation(pressMutation(ACT_KIND.AGENTS_CHAT_EDIT));
  const [editing, setEditing] = useState<string | undefined>(undefined);

  const onSave = useCallback(
    (messageId: string, typed: string, was: string, answers?: InboxAnswers) => {
      const text = typed.trim();
      setEditing(undefined);

      if (answers === undefined && (text === "" || text === was)) return;
      const { promise: settled, resolve } = Promise.withResolvers<void>();
      const picked = answers === undefined ? undefined : { answers };
      drawAhead(
        client,
        (state) =>
          withChatMessagesDrawn(state, agentId, (messages) =>
            withEditPress(messages, { messageId, text, ...picked, editedAt: Date.now() }),
          ),
        settled,
      );

      edit({ agentId, messageId, text, ...picked, clientKey: crypto.randomUUID() }).then(
        (answer) => {
          if ("failure" in answer) {
            showToast({
              words: CHAT_EDIT_WORDS.REFUSED,
              tone: STATUS_TONE.DANGER,
              failure: {
                surface: FAILURE_SURFACE.ACT,
                act: ACT_KIND.AGENTS_CHAT_EDIT,
                cause: answer,
                about: failureAboutOf({ agentId }),
              },
            });
          }

          resolve();
        },
        () => resolve(),
      );
    },
    [agentId, client, edit],
  );

  return useMemo(
    () => ({
      editing,
      box,
      onOpen: setEditing,
      onClose: () => setEditing(undefined),
      onSave,
    }),
    [editing, box, onSave],
  );
}

export interface ChatEditBox {
  readonly agentId: string;
  readonly keywords?: readonly string[] | undefined;
  readonly skills?: SkillSource | undefined;
}

const EDIT_WORDING: ComposerWords = {
  placeholder: REWIND_WORDS.EDIT,
  label: REWIND_WORDS.EDIT,
  send: CHAT_EDIT_WORDS.SAVE,
};

const noop = () => undefined;

interface ChatEditAsk {
  readonly question: React.ReactNode;
  readonly saves: (text: string) => boolean;
}

export function ChatEditField({
  messageId,
  words,
  box,
  ask,
  onSave,
  onCancel,
}: {
  messageId: string;
  words: string;
  box: ChatEditBox;
  ask?: ChatEditAsk | undefined;
  onSave: (text: string) => void;
  onCancel: () => void;
}): React.JSX.Element {
  const place: EditPlace = { kind: DRAFT_PLACE.EDIT, agentId: box.agentId, messageId };
  const kept = useDraft(place).draft;
  const writer = useDraftWriter();
  const [draft, setDraft] = useState(() => (kept === EMPTY_DRAFT ? words : kept.text));
  const held = useRef(draft);
  held.current = draft;

  const updateHeld: HeldUpdate = (next) => {
    const moved = next({ text: held.current, attachments: [] });

    if (moved === undefined) return;
    held.current = moved.text;
    setDraft(moved.text);
    writer.update(place, (was) =>
      moved.text === words ? EMPTY_DRAFT : { ...was, text: moved.text },
    );
  };

  const composer: AgentComposerControl = {
    held: { words: useHandedWords(draft), attachments: [] },
    updateHeld,
    sending: false,
    note: undefined,
    closed: undefined,
    send: () => {
      writer.update(place, () => EMPTY_DRAFT);
      onSave(held.current);
    },
    retry: noop,
    sent: [],
  };

  return (
    <AgentComposer
      agentId={box.agentId}
      status={AGENT_STATUS.COMPLETED}
      composer={composer}
      model={undefined}
      models={undefined}
      modelsFailed={false}
      readModels={noop}
      usage={undefined}
      servers={undefined}
      onStop={() => Promise.resolve(false)}
      followsUp
      keywords={box.keywords}
      skills={box.skills}
      takesFiles={false}
      inPlace
      wording={EDIT_WORDING}
      answer={
        ask === undefined
          ? undefined
          : {
              question: ask.question,
              sendable: ask.saves(draft),
              inWords: false,
              refuses: undefined,
              note: undefined,
            }
      }
      onLeave={onCancel}
      beforeSend={() => (
        <Button variant={BUTTON_VARIANT.QUIET} onClick={onCancel}>
          <ReplayUnmask>{CHAT_EDIT_WORDS.CANCEL}</ReplayUnmask>
        </Button>
      )}
    />
  );
}

export function AnswerEditField({
  messageId,
  itemId,
  words,
  box,
  edit,
  title,
  onSave,
  onCancel,
}: {
  messageId: string;
  itemId: string | undefined;
  words: string;
  box: ChatEditBox;
  edit: AnswerEdit;
  title: string | undefined;
  onSave: (text: string, answers: InboxAnswers | undefined) => void;
  onCancel: () => void;
}): React.JSX.Element {
  const [draft, setDraft] = useState<InboxDraft>(edit.answered.draft);
  const pane = useRef<HTMLDivElement>(null);
  const images = useChatAsks()?.inbox.images;

  const field = (
    <div ref={pane} className="min-w-0">
      <ChatEditField
        messageId={messageId}
        words={words}
        box={box}
        ask={{
          question: (
            <DraftQuestion pane={pane}>
              <AskControls
                ask={edit.answered.ask}
                title={title}
                doors={{
                  draft,
                  disabled: false,
                  text: {
                    self: box.agentId,
                    agent: undefined,
                    skills: box.skills,
                    keywords: box.keywords ?? [],
                    onEnter: () => sendFromPane(pane.current),
                  },
                  onDraft: setDraft,
                }}
                numbered={false}
              />
            </DraftQuestion>
          ),
          saves: (text) => answerEditSaves(edit, draft, text.trim()),
        }}
        onSave={(text) => onSave(text, answerEdited(edit, draft, text.trim()))}
        onCancel={onCancel}
      />
    </div>
  );

  return itemId === undefined || images === undefined ? (
    field
  ) : (
    <InboxPictures itemId={itemId} control={images}>
      {field}
    </InboxPictures>
  );
}
