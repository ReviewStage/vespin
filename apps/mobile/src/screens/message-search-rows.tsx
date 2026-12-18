import {
  MESSAGE_FILTER_WORDS,
  MESSAGE_SORT_WORDS,
  type MessageFilterMenu,
  messageFromMenu,
  messageInMenu,
} from "@repo/features/message-search-filters-model";
import {
  MESSAGE_HIT_AUTHOR,
  MESSAGE_HIT_ICON,
  MESSAGE_HIT_OPENING,
  type MessageHitOpening,
  messageHitAuthor,
  messageHitIcon,
  messageHitMarks,
  messageHitPlaceHeading,
  messageHitPlaces,
  messageHitWho,
  type OpenedMessageHit,
} from "@repo/features/message-search-model";
import { MESSAGE_SEARCH_SORT, type MessageSearchSort } from "@repo/features/message-search-query";
import { agentName, providerOf } from "@repo/features/model-label";
import { agoText } from "@repo/features/time-format";
import {
  type FieldMenu,
  GLYPH,
  type Glyph,
  type ListFilter,
  type ListFilters,
  ListSection,
  MESSAGE_HIT_LEAD,
  type MessageHitLead,
  MessageHitRow,
  SECTION_LOOK,
} from "@repo/ui-native";
import { type ComponentProps, useMemo } from "react";
import { useWorkspaceManagers } from "../agents/use-managers.js";
import { type PictureOf, useHeldMembers } from "../member-pictures.js";

const SORTS: readonly MessageSearchSort[] = Object.values(MESSAGE_SEARCH_SORT);

const MESSAGE_HIT_GLYPH = {
  [MESSAGE_HIT_OPENING.CHAT]: GLYPH.COMMENT,
  [MESSAGE_HIT_OPENING.THREAD]: GLYPH.COMMENT,
  [MESSAGE_HIT_OPENING.INBOX]: GLYPH.INBOX,
  [MESSAGE_HIT_OPENING.TASK]: GLYPH.TASK,
} as const satisfies Record<MessageHitOpening["kind"], Glyph>;

function hitLead(opened: OpenedMessageHit): MessageHitLead {
  const icon = messageHitIcon(opened.hit);

  switch (icon.kind) {
    case MESSAGE_HIT_ICON.MANAGER_OR_AGENT:
      return {
        kind: MESSAGE_HIT_LEAD.FACE,
        face: {
          agent: true,
          manager: icon.face,
          harness: icon.model === undefined ? undefined : providerOf(icon.model),
        },
      };

    case MESSAGE_HIT_ICON.TASK:
      return icon.status === undefined
        ? { kind: MESSAGE_HIT_LEAD.GLYPH, glyph: MESSAGE_HIT_GLYPH[opened.opening.kind] }
        : { kind: MESSAGE_HIT_LEAD.STATUS, status: icon.status };

    case MESSAGE_HIT_ICON.INBOX:
      return { kind: MESSAGE_HIT_LEAD.GLYPH, glyph: GLYPH.THREAD, line: icon.line };

    case MESSAGE_HIT_ICON.GENERIC:
      return { kind: MESSAGE_HIT_LEAD.GLYPH, glyph: MESSAGE_HIT_GLYPH[opened.opening.kind] };
  }
}

function authorLead(opened: OpenedMessageHit, pictureOf: PictureOf): MessageHitLead {
  const author = messageHitAuthor(opened.hit);

  if (author === undefined) return hitLead(opened);

  switch (author.kind) {
    case MESSAGE_HIT_AUTHOR.PERSON:
      return {
        kind: MESSAGE_HIT_LEAD.FACE,
        face: {
          agent: false,
          person: {
            name: author.name ?? messageHitWho(opened.hit),
            id: author.userId,
            picture: pictureOf(author.userId),
          },
        },
      };

    case MESSAGE_HIT_AUTHOR.AGENT:
      return {
        kind: MESSAGE_HIT_LEAD.FACE,
        face: {
          agent: true,
          manager: author.face,
          harness: author.model === undefined ? undefined : providerOf(author.model),
        },
      };
  }
}

function hitHeading(opened: OpenedMessageHit, workspaceName: string | undefined): string {
  const [place] = messageHitPlaces([opened]);

  return place === undefined ? opened.hit.placeName : messageHitPlaceHeading(place, workspaceName);
}

function FoundMessageRow({
  opened,
  wraps,
  workspaceName,
  pictureOf,
}: {
  readonly opened: OpenedMessageHit;
  readonly wraps: boolean;
  readonly workspaceName: string | undefined;
  readonly pictureOf: PictureOf;
}) {
  const { hit } = opened;

  return (
    <MessageHitRow
      id={hit.id}
      who={messageHitWho(hit)}
      place={`${hitHeading(opened, workspaceName)} · ${agoText(hit.at, Date.now())}`}
      snippet={hit.snippet}
      marks={messageHitMarks(hit)}
      wraps={wraps}
      lead={authorLead(opened, pictureOf)}
      at={hit.at}
    />
  );
}

type SectionCut = Pick<ComponentProps<typeof ListSection>, "more" | "footer">;

export function MessageHitSections({
  hits,
  total,
  titled,
  title,
  cut,
  workspaceName,
  pictureOf,
}: {
  readonly hits: readonly OpenedMessageHit[];
  readonly total: number;
  readonly titled: boolean;
  readonly title: string;
  readonly cut: SectionCut;
  readonly workspaceName: string | undefined;
  readonly pictureOf: PictureOf;
}) {
  if (hits.length === 0) return null;

  return (
    <ListSection
      look={SECTION_LOOK.GROUP}
      title={titled ? title : undefined}
      count={total}
      {...cut}
    >
      {hits.map((opened) => (
        <FoundMessageRow
          key={opened.hit.id}
          opened={opened}
          wraps={!titled}
          workspaceName={workspaceName}
          pictureOf={pictureOf}
        />
      ))}
    </ListSection>
  );
}

function fieldMenu(menu: MessageFilterMenu, setQuery: (typed: string) => void): FieldMenu {
  return {
    label: menu.title,
    choices: menu.choices.map((choice) => ({
      label: choice.label,
      on: choice.on,
      onPress: () => setQuery(choice.typed),
    })),
  };
}

export function useSearchFilters({
  query,
  setQuery,
  sort,
  setSort,
  workspaceId,
  type,
  tally,
  messages,
}: {
  readonly query: string;
  readonly setQuery: (typed: string) => void;
  readonly sort: MessageSearchSort;
  readonly setSort: (sort: MessageSearchSort) => void;
  readonly workspaceId: string | undefined;
  readonly type: ListFilter;
  readonly tally: string | undefined;
  readonly messages: boolean;
}): ListFilters {
  const members = useHeldMembers(workspaceId).members;
  const managers = useWorkspaceManagers(workspaceId);

  const names = useMemo(
    () => ({
      members: (members ?? []).map((member) => member.name),
      managers: managers.map((manager) => agentName(manager)),
    }),
    [members, managers],
  );

  const from = messageFromMenu(query, names);
  const into = messageInMenu(query, names);

  if (!messages) return { label: MESSAGE_FILTER_WORDS.FILTERS, filters: [type], tally };

  return {
    label: MESSAGE_FILTER_WORDS.FILTERS,
    filters: [
      type,
      { label: from.label, set: from.set, menu: fieldMenu(from, setQuery) },
      { label: into.label, set: into.set, menu: fieldMenu(into, setQuery) },
    ],
    tally,
    order: {
      label: MESSAGE_SORT_WORDS[sort],
      menu: {
        label: MESSAGE_FILTER_WORDS.SORT,
        choices: SORTS.map((each) => ({
          label: MESSAGE_SORT_WORDS[each],
          on: each === sort,
          onPress: () => setSort(each),
        })),
      },
    },
  };
}
