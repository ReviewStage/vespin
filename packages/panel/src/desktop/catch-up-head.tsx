import { CATCH_UP_WORDS, catchUpLeftWords } from "@repo/features/catch-up-model";
import { IconButton, Tooltip } from "@repo/ui";
import { GLYPH } from "@repo/ui/icons";
import type { FocusFinish, FocusStanding } from "../tasks/inbox-focus.js";
import { useLaterOverdue } from "../tasks/later-list.js";
import {
  INBOX_HEAD_VIEW,
  INBOX_VIEW_GLYPH,
  INBOX_VIEW_WORDS,
  type InboxHeadView,
  type InboxViewChoice,
} from "./inbox-views.js";
import { PhoneBack, PhoneHead, PlaceMore, type TaskHeadBack } from "./phone-head.js";

function CatchUpMenu({
  workspaceId,
  choice,
  shown,
  finish,
}: {
  workspaceId: string | undefined;
  choice: InboxViewChoice;
  shown: boolean;
  finish: FocusFinish | undefined;
}): React.JSX.Element {
  const overdue = useLaterOverdue(workspaceId);

  const viewItem = (view: InboxHeadView, detail?: string) => ({
    label: INBOX_VIEW_WORDS[view],
    icon: INBOX_VIEW_GLYPH[view],
    checked: choice.view === view,
    detail,
    onSelect: () => choice.onTurn(view),
  });

  return (
    <PlaceMore
      thing={CATCH_UP_WORDS.TITLE}
      shown={shown}
      groups={() => [
        ...(finish === undefined
          ? []
          : [[{ label: finish.label, icon: finish.icon, onSelect: finish.onAct }]]),
        [
          ...choice.shown
            .filter((view) => view !== INBOX_HEAD_VIEW.FOCUS)
            .map((view) => viewItem(view)),
          viewItem(INBOX_HEAD_VIEW.LATER, overdue === 0 ? undefined : `${String(overdue)} overdue`),
        ],
      ]}
    />
  );
}

export function CatchUpHead({
  workspaceId,
  choice,
  shown,
  away,
  standing,
}: {
  workspaceId: string | undefined;
  choice: InboxViewChoice;
  shown: boolean;
  away: TaskHeadBack | undefined;
  standing?: FocusStanding | undefined;
}): React.JSX.Element {
  const { view, onTurn } = choice;
  const onDeck = view === INBOX_HEAD_VIEW.FOCUS;
  const left = standing?.left ?? 0;
  const previous = standing?.back;

  const back = onDeck
    ? away
    : { label: CATCH_UP_WORDS.TITLE, onPress: () => onTurn(INBOX_HEAD_VIEW.FOCUS) };

  const deckTitle = left > 0 ? catchUpLeftWords(left) : CATCH_UP_WORDS.TITLE;

  return (
    <PhoneHead
      place="inbox"
      start={back === undefined ? null : <PhoneBack back={back} />}
      title={onDeck ? deckTitle : INBOX_VIEW_WORDS[view]}
      end={
        <>
          {previous === undefined ? null : (
            <Tooltip label={CATCH_UP_WORDS.PREVIOUS}>
              <IconButton
                icon={<GLYPH.GO_BACK />}
                label={CATCH_UP_WORDS.PREVIOUS}
                onClick={previous}
              />
            </Tooltip>
          )}
          <CatchUpMenu
            workspaceId={workspaceId}
            choice={choice}
            shown={shown}
            finish={standing?.finish}
          />
        </>
      }
    />
  );
}
