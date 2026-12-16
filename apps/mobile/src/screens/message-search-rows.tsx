import { MANAGER_CHAT_AUTHOR } from "@repo/features/manager-chat-live";
import {
  MESSAGE_FILTER_WORDS,
  MESSAGE_SORT_WORDS,
  type MessageFilterMenu,
  messageFromMenu,
  messageInMenu,
} from "@repo/features/message-search-filters-model";
import { MESSAGE_SEARCH_FIELD } from "@repo/features/message-search-live";
import {
  MESSAGE_HIT_ICON,
  MESSAGE_HIT_OPENING,
  type MessageHitOpening,
  messageHitIcon,
  messageHitMarks,
  messageHitPlaceHeading,
  messageHitPlaces,
  messageHitWho,
  type OpenedMessageHit,
} from "@repo/features/message-search-model";
import { MESSAGE_SEARCH_SORT, type MessageSearchSort } from "@repo/features/message-search-query";
import { agentName, providerOf } from "@repo/features/model-label";
import {
  type FieldMenu,
  GLYPH,
  type Glyph,
  type ListFilters,
  ListRow,
  ListSection,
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

type HitLead = Pick<ComponentProps<typeof ListRow>, "lead" | "line" | "glyph">;

function hitLead(opened: OpenedMessageHit): HitLead {
  const icon = messageHitIcon(opened.hit);

  switch (icon.kind) {
    case MESSAGE_HIT_ICON.MANAGER_OR_AGENT:
      return {
        lead: {
          agent: {
            face: icon.face,
            harness: icon.model === undefined ? undefined : providerOf(icon.model),
          },
        },
      };

    case MESSAGE_HIT_ICON.TASK:
      return icon.status === undefined
        ? { glyph: MESSAGE_HIT_GLYPH[opened.opening.kind] }
        : { lead: { status: icon.status } };

    case MESSAGE_HIT_ICON.INBOX:
      return { line: icon.line, glyph: GLYPH.THREAD };

    case MESSAGE_HIT_ICON.GENERIC:
      return { glyph: MESSAGE_HIT_GLYPH[opened.opening.kind] };
  }
}

function MessageHitRow({
  opened,
  title,
  wraps,
  pictureOf,
}: {
  readonly opened: OpenedMessageHit;
  readonly title: string;
  readonly wraps: boolean;
  readonly pictureOf: PictureOf;
}) {
  const { hit } = opened;
  const userId = hit.authorUserId ?? undefined;
  const author = hit.field === MESSAGE_SEARCH_FIELD.MESSAGE ? hit.authorName : null;

  return (
    <ListRow
      id={hit.id}
      title={title}
      summary={hit.snippet}
      summaryMarks={messageHitMarks(hit)}
      summaryWraps={wraps}
      {...hitLead(opened)}
      at={hit.at}
      face={
        author === null
          ? undefined
          : {
              name: author,
              id: userId,
              picture: pictureOf(userId),
              bot: hit.authorKind === MANAGER_CHAT_AUTHOR.AGENT,
            }
      }
    />
  );
}

function hitHeading(opened: OpenedMessageHit, workspaceName: string | undefined): string {
  const [place] = messageHitPlaces([opened]);

  return place === undefined ? opened.hit.placeName : messageHitPlaceHeading(place, workspaceName);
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
  const places = useMemo(() => messageHitPlaces(hits), [hits]);

  if (hits.length === 0) return null;

  if (titled) {
    return (
      <ListSection title={title} count={total} {...cut}>
        {hits.map((opened) => (
          <MessageHitRow
            key={opened.hit.id}
            opened={opened}
            title={hitHeading(opened, workspaceName)}
            wraps={false}
            pictureOf={pictureOf}
          />
        ))}
      </ListSection>
    );
  }

  return (
    <>
      {places.map((place, at) => (
        <ListSection
          key={place.placeId}
          title={messageHitPlaceHeading(place, workspaceName)}
          {...(at === places.length - 1 ? cut : {})}
        >
          {place.hits.map((opened) => (
            <MessageHitRow
              key={opened.hit.id}
              opened={opened}
              title={messageHitWho(opened.hit)}
              wraps
              pictureOf={pictureOf}
            />
          ))}
        </ListSection>
      ))}
    </>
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

export function useMessageFilters({
  query,
  setQuery,
  sort,
  setSort,
  workspaceId,
}: {
  readonly query: string;
  readonly setQuery: (typed: string) => void;
  readonly sort: MessageSearchSort;
  readonly setSort: (sort: MessageSearchSort) => void;
  readonly workspaceId: string | undefined;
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

  return {
    label: MESSAGE_FILTER_WORDS.FILTERS,
    filters: [
      {
        label: MESSAGE_SORT_WORDS[sort],
        set: sort !== MESSAGE_SEARCH_SORT.BEST,
        menu: {
          label: MESSAGE_FILTER_WORDS.SORT,
          choices: SORTS.map((each) => ({
            label: MESSAGE_SORT_WORDS[each],
            on: each === sort,
            onPress: () => setSort(each),
          })),
        },
      },
      { label: from.label, set: from.set, menu: fieldMenu(from, setQuery) },
      { label: into.label, set: into.set, menu: fieldMenu(into, setQuery) },
    ],
  };
}
