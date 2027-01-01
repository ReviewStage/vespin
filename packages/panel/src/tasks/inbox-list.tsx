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
import { managerLockWords } from "@repo/features/manager-members-view";
import type { CatalogModel } from "@repo/features/models-wire";
import {
  EmptyState,
  LIST_ROW_INK,
  LIST_ROW_LEAD,
  LIST_ROW_META,
  List,
  ListRow,
  RowHint,
  RowHintOptions,
  Skeleton,
  SkeletonRegion,
  UnreadMark,
} from "@repo/ui";
import { TAB_WORDS } from "@repo/ui/tab-strip-model";
import type { VirtualRowPlace } from "@repo/ui/virtual-rows";
import { memo, useContext } from "react";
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
import { BareInboxZeroContext, NoOpenAsks } from "./inbox-zero.js";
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
): InboxRowDraftResult {
  const picks = rowPicks(draft, item);

  const ticks =
    picks !== undefined &&
    draftHoldsPicks(picks) &&
    ((picks.steps ?? []).length > 0 || picks.press !== undefined);

  return {
    drafted: rowDrafted(draft, item),
    ticked: ticks ? inboxShownTicks(item, picks) : NO_TICKS,
  };
}

export const InboxItemRow = memo(function InboxItemRow({
  listed,
  drafted,
  ticked,
  models,
  readerId,
  needsYouShown,
  ref,
  onChoose,
  onMark,
  onResolve,
  later,
  place,
}: {
  listed: InboxListed<InboxAnyHolder>;
  drafted: boolean;
  ticked: readonly number[];
  models: readonly CatalogModel[] | undefined;
  readerId: string | undefined;
  needsYouShown: boolean;
  ref?: React.RefCallback<HTMLElement> | undefined;
  onChoose: (listed: InboxListed<InboxAnyHolder>) => void;
  onMark?: ((listed: InboxListed<InboxAnyHolder>, unread: boolean) => void) | undefined;
  onResolve?: InboxResolver | undefined;
  later?: InboxLaterDoors | undefined;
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
        leading={subject.mark}
        title={title.drawn}
        titleReplayMasked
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
            <PrivateName lock={"agent" in holder ? managerLockWords(holder.agent) : undefined}>
              {holderLabel}
            </PrivateName>
          ),
        }}
        leadAt={LIST_ROW_LEAD.ABOVE}
        meta={
          <InboxItemMarks
            listed={listed}
            readerId={readerId}
            standing={false}
            drafted={drafted}
            needsYouSaid={!needsYouShown}
          />
        }
        metaAt={LIST_ROW_META.TITLE}
        unread={unread}
        unreadWords={UNREAD}
        hint={{ Hint: RowHint, label: title.words }}
        onPress={() => onChoose(listed)}
        onOpenInTab={openInTab}
        menu={{ ...rowMenu(ITEM_THING, groups()), subject }}
        more={!coarse}
        place={place}
      />
    </RowHintOptions>
  );
});

export function InboxEmpty(): React.JSX.Element {
  const bare = useContext(BareInboxZeroContext);

  if (bare) return <NoOpenAsks />;

  return (
    <EmptyState icon={<EntityGlyph kind={ENTITY_KIND.INBOX} />} title={INBOX_FEED_EMPTY.CAUGHT_UP}>
      {INBOX_FEED_EMPTY.CAUGHT_UP_LINE}
    </EmptyState>
  );
}

export function InboxListSkeleton(): React.JSX.Element {
  return (
    <SkeletonRegion label={READING_INBOX}>
      <List label={TAB_WORDS.INBOX}>
        {SKELETON_ROWS.map(({ task, title, preview }) => (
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
