import { ENTITY_KIND } from "@repo/features/entity-kind";
import type { InboxRow } from "@repo/features/inbox-digest";
import { draftHoldsPicks, inboxShownTicks } from "@repo/features/inbox-draft";
import {
  holderName,
  INBOX_FEED_EMPTY,
  type InboxAnyHolder,
  type InboxListed,
  inboxLineKind,
  inboxPreviewHeard,
  isUnread,
  READING_INBOX,
} from "@repo/features/inbox-list-model";
import { inboxAddressedTo } from "@repo/features/inbox-wire";
import type { CatalogModel } from "@repo/features/models-wire";
import { countWords, TERM } from "@repo/features/words";
import {
  EmptyState,
  type EmptyStateAction,
  LIST_ROW_CURRENT,
  LIST_ROW_CURRENT_LOOK,
  LIST_ROW_INK,
  LIST_ROW_LEAD,
  LIST_ROW_META,
  List,
  ListRow,
  RowHint,
  RowHintOptions,
  type SelectionAct,
  Skeleton,
  SkeletonRegion,
  selectionMenu,
  UnreadMark,
} from "@repo/ui";
import { ReplayUnmask } from "@repo/ui/session-replay-marks";
import { TAB_WORDS } from "@repo/ui/tab-strip-model";
import type { VirtualRowPlace } from "@repo/ui/virtual-rows";
import { memo } from "react";
import { useCoarsePointer } from "../coarse-pointer.js";
import { type InboxRowDraft, rowDrafted, rowPicks } from "../composer-drafts.js";
import { rowMenu } from "../desktop/action-menu.js";
import { EntityGlyph } from "../entities/entity-glyph.js";
import { HolderGlyph } from "../entities/holder-glyph.js";
import { useMemberDirectory, usePerson } from "../member-directory.js";
import { LineWords } from "./file-chips.js";
import type { InboxResolver } from "./inbox-close.js";
import { type InboxLaterDoors, useInboxItemActions } from "./inbox-item-actions.js";
import {
  addressedWords,
  InboxItemCard,
  InboxItemMarks,
  inboxLineGlyph,
  useInboxStanding,
} from "./inbox-item-parts.js";
import { useInboxLinePieces } from "./inbox-message.js";
import { PrivateName } from "./private-name.js";
import { useStoredTitle } from "./stored-title.js";
import { usePlainLinkNames } from "./use-link-standing.js";

const ITEM_THING = "Inbox item";

const UNREAD = "Unread";

const SKELETON_ROWS = [
  { task: "40%", title: "68%", preview: "84%" },
  { task: "32%", title: "52%", preview: "70%" },
  { task: "44%", title: "74%", preview: "90%" },
  { task: "28%", title: "46%", preview: "62%" },
  { task: "36%", title: "60%", preview: "78%" },
] as const;

const SKELETON_TIME = "20px";

const NO_TICKS: readonly number[] = [];

type InboxRowDraftResult = { readonly drafted: boolean; readonly ticked: readonly number[] };

export function inboxRowDraft(
  draft: InboxRowDraft | undefined,
  item: InboxRow,
  open: boolean,
): InboxRowDraftResult {
  const picks = rowPicks(draft, item);

  const ticks =
    picks !== undefined &&
    draftHoldsPicks(picks) &&
    ((picks.steps ?? []).length > 0 || picks.press !== undefined);

  return {
    drafted: !open && rowDrafted(draft, item),
    ticked: ticks ? inboxShownTicks(item, picks) : NO_TICKS,
  };
}

interface InboxChosen {
  readonly count: number;
  readonly acts: readonly SelectionAct[];
}

export const InboxItemRow = memo(function InboxItemRow({
  listed,
  chosen,
  open = chosen,
  current = chosen,
  drafted = false,
  ticked = NO_TICKS,
  models,
  readerId,
  face = true,
  muted = false,
  needsYouShown = false,
  ref,
  selectKey,
  onChoose,
  onMark,
  onResolve,
  later,
  several,
  place,
}: {
  listed: InboxListed<InboxAnyHolder>;
  chosen: boolean;
  open?: boolean;
  current?: boolean;
  drafted?: boolean;
  ticked?: readonly number[];
  models: readonly CatalogModel[] | undefined;
  readerId: string | undefined;
  face?: boolean;
  muted?: boolean;
  needsYouShown?: boolean;
  ref?: React.RefCallback<HTMLElement> | undefined;
  selectKey?: string | undefined;
  onChoose: (listed: InboxListed<InboxAnyHolder>) => void;
  onMark?: ((listed: InboxListed<InboxAnyHolder>, unread: boolean) => void) | undefined;
  onResolve?: InboxResolver | undefined;
  later?: InboxLaterDoors | undefined;
  several?: InboxChosen | undefined;
  place?: VirtualRowPlace | undefined;
}): React.JSX.Element {
  const { holder, item } = listed;
  const unread = isUnread(item);
  const links = usePlainLinkNames();
  const title = useStoredTitle(item.title);
  const directory = useMemberDirectory();
  const reader = directory.readerId ?? readerId;
  const { nameOf } = useInboxStanding(listed, readerId);
  const lineKind = inboxLineKind(item);
  const preview = useInboxLinePieces(item, nameOf, ticked);
  const heard = inboxPreviewHeard(item, nameOf, ticked, links);
  const addressedTo = inboxAddressedTo(item);
  const addressee = usePerson(addressedTo);
  const coarse = useCoarsePointer();

  const holderLabel =
    addressedTo === undefined || addressedTo.userId === reader
      ? holderName(holder)
      : `${holderName(holder)} · ${addressedWords(addressee)}`;

  const subject = {
    mark: <UnreadMark unread={unread} />,
    name: title.words,
    detail: holderLabel,
  };

  const { groups, openInTab } = useInboxItemActions(item, {
    onMark: onMark === undefined ? undefined : (_item, next) => onMark(listed, next),
    onResolve,
    later,
  });

  return (
    <RowHintOptions
      card={
        <InboxItemCard listed={listed} title={title.drawn} models={models} readerId={readerId} />
      }
    >
      <ListRow
        ref={ref}
        ink={LIST_ROW_INK.SIDEBAR}
        currentLook={LIST_ROW_CURRENT_LOOK.TINT}
        leading={subject.mark}
        title={title.drawn}
        description={
          <span
            className="inbox-row-line [&>svg]:me-tight-gap [&>svg]:size-caption-glyph [&>svg]:align-[-0.125em] [&>svg]:text-attention data-[line=settled]:[&>svg]:text-complete"
            data-line={lineKind}
          >
            {inboxLineGlyph(lineKind)}
            <LineWords pieces={preview} />
          </span>
        }
        describedAs={heard}
        lead={{
          icon: <HolderGlyph holder={holder} />,
          label: (
            <PrivateName isPrivate={"agent" in holder && holder.agent.isPrivate}>
              {holderLabel}
            </PrivateName>
          ),
        }}
        leadAt={LIST_ROW_LEAD.ABOVE}
        meta={
          <InboxItemMarks
            listed={listed}
            readerId={readerId}
            open={open}
            face={face}
            standing={false}
            drafted={drafted}
            needsYouSaid={!needsYouShown}
          />
        }
        metaAt={LIST_ROW_META.TITLE}
        current={current ? LIST_ROW_CURRENT.PAGE : undefined}
        unread={unread}
        unreadWords={UNREAD}
        muted={muted}
        hint={{ Hint: RowHint, label: title.words }}
        selectKey={selectKey}
        selectBox={!coarse}
        onPress={() => onChoose(listed)}
        onOpenInTab={openInTab}
        menu={
          several === undefined
            ? { ...rowMenu(ITEM_THING, groups(), undefined, true), subject }
            : {
                ...rowMenu(ITEM_THING, selectionMenu(several.acts), undefined, true),
                subject,
                heading: countWords(several.count, TERM.INBOX_ITEM),
              }
        }
        more={!coarse}
        place={place}
      />
    </RowHintOptions>
  );
});

export function InboxEmpty({
  action,
  children,
}: {
  action?: EmptyStateAction | undefined;
  children?: string | undefined;
}): React.JSX.Element {
  return (
    <ReplayUnmask>
      {children === undefined ? (
        <EmptyState
          replayUnmasked
          icon={<EntityGlyph kind={ENTITY_KIND.INBOX} />}
          title={INBOX_FEED_EMPTY.CAUGHT_UP}
          action={action}
        >
          {INBOX_FEED_EMPTY.CAUGHT_UP_LINE}
        </EmptyState>
      ) : (
        <EmptyState replayUnmasked icon={<EntityGlyph kind={ENTITY_KIND.INBOX} />} action={action}>
          {children}
        </EmptyState>
      )}
    </ReplayUnmask>
  );
}

export function InboxListSkeleton({
  rows = SKELETON_ROWS.length,
  label = READING_INBOX,
}: {
  rows?: number;
  label?: string;
}): React.JSX.Element {
  return (
    <SkeletonRegion label={label}>
      <List label={TAB_WORDS.INBOX}>
        {SKELETON_ROWS.slice(0, rows).map(({ task, title, preview }) => (
          <ListRow
            key={title}
            leading={<UnreadMark unread={false} />}
            lead={{ icon: null, label: <Skeleton width={task} /> }}
            leadAt={LIST_ROW_LEAD.ABOVE}
            title={<Skeleton width={title} />}
            description={<Skeleton width={preview} />}
            meta={<Skeleton width={SKELETON_TIME} />}
            metaAt={LIST_ROW_META.TITLE}
          />
        ))}
      </List>
    </SkeletonRegion>
  );
}

export const INBOX_ROW_ESTIMATE_PX = 72;
