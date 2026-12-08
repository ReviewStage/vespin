import {
  LATER_FILTER_EMPTY,
  LATER_FILTER_LABEL,
  LATER_LIST_WORDS,
} from "@repo/features/later-list-words";
import { LATER_FILTER, type LaterFilter, laterList } from "@repo/features/later-model";
import { HELD_STANDING } from "@repo/host/held-read";
import {
  EmptyState,
  GLYPH,
  LaterRow,
  LIST_LOOK,
  RowForEach,
  RowList,
  Screen,
  useMinute,
} from "@repo/ui-native";
import { Stack, useRouter } from "expo-router";
import { useState } from "react";
import { type LaterShownRow, laterOpens, useLater } from "../later/use-later.js";
import { useMemberPictures } from "../member-pictures.js";
import { useOnOwnTab } from "../tab-route.js";

const LATER_FILTERS: readonly LaterFilter[] = Object.values(LATER_FILTER);

const FIRST_SHOWN: readonly LaterFilter[] = [
  LATER_FILTER.OVERDUE,
  LATER_FILTER.UPCOMING,
  LATER_FILTER.NO_REMINDER,
  LATER_FILTER.COMPLETED,
];

const SCREEN_OPTIONS = { title: LATER_LIST_WORDS.TITLE, headerLargeTitleEnabled: false } as const;

function laterKey(row: LaterShownRow): string {
  return row.id;
}

export function LaterScreen() {
  const router = useRouter();
  const onOwnTab = useOnOwnTab();
  const pictureOf = useMemberPictures();
  const now = useMinute();
  const [chosen, choose] = useState<LaterFilter>();

  const open = (row: LaterShownRow) => {
    const route = laterOpens(row.subject);

    if (route !== undefined) router.push(onOwnTab(route));
  };

  const later = useLater(open);
  const { counts } = laterList(later.rows, LATER_FILTER.OVERDUE, now);
  const filter = chosen ?? FIRST_SHOWN.find((each) => counts[each] > 0) ?? LATER_FILTER.UPCOMING;
  const { items } = laterList(later.rows, filter, now);
  const reading = later.standing === HELD_STANDING.NEVER;
  const failed = later.standing === HELD_STANDING.NEVER_FAILED;

  const scopes = {
    label: LATER_LIST_WORDS.FILTERS,
    scopes: LATER_FILTERS.map((each) => ({
      label: LATER_FILTER_LABEL[each],
      count: each === LATER_FILTER.COMPLETED ? undefined : counts[each],
      selected: each === filter,
      onPress: () => choose(each),
    })),
  };

  const empty = failed ? (
    <EmptyState
      title={LATER_LIST_WORDS.NOT_READ}
      symbol={GLYPH.FAILED}
      readFailed
      retry={later.retry}
    />
  ) : reading ? (
    <EmptyState title={LATER_LIST_WORDS.READING} symbol={GLYPH.LATER} loading />
  ) : items.length === 0 ? (
    <EmptyState title={LATER_FILTER_EMPTY[filter]} symbol={GLYPH.LATER} />
  ) : undefined;

  const byId = new Map(items.map((row) => [row.id, row]));

  return (
    <>
      <Stack.Screen options={SCREEN_OPTIONS} />
      <Screen>
        <RowList
          look={LIST_LOOK.PLAIN}
          scopes={scopes}
          empty={empty}
          onRefresh={later.retry}
          onSelect={(id) => {
            const row = byId.get(id);

            if (row !== undefined) open(row);
          }}
        >
          <RowForEach data={items} keyOf={laterKey}>
            {(row) => {
              const swipes = later.rowSwipes(row);

              return (
                <LaterRow
                  id={row.id}
                  subject={row.subject}
                  savedAt={row.savedAt}
                  remindAt={row.remindAt}
                  completedAt={row.completedAt}
                  pictureOf={pictureOf}
                  menu={later.rowMenu(row)}
                  leadingActions={swipes.leading}
                  trailingActions={swipes.trailing}
                />
              );
            }}
          </RowForEach>
        </RowList>
      </Screen>
      {later.sheet}
    </>
  );
}
