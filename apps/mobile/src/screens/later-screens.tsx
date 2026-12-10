import {
  LATER_LIST_WORDS,
  LATER_SECTION_LABEL,
  LATER_SECTIONS,
  LATER_SECTIONS_OPEN_AT_FIRST,
  type LaterSection,
} from "@repo/features/later-list-words";
import { laterList } from "@repo/features/later-model";
import { providerOf } from "@repo/features/model-label";
import { HELD_STANDING } from "@repo/host/held-read";
import {
  EmptyState,
  GLYPH,
  type LaterAgentLook,
  LaterRow,
  LIST_LOOK,
  ListSection,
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
import { useAgentRowsOf } from "../tasks/task-windows.js";

const SCREEN_OPTIONS = { title: LATER_LIST_WORDS.TITLE, headerLargeTitleEnabled: false } as const;

function laterKey(row: LaterShownRow): string {
  return row.id;
}

function writtenByAgents(rows: readonly LaterShownRow[]): readonly string[] {
  return [
    ...new Set(
      rows.flatMap((row) =>
        "agentId" in row.subject && row.subject.agentId !== null ? [row.subject.agentId] : [],
      ),
    ),
  ];
}

function useLaterAgents(
  rows: readonly LaterShownRow[],
): (agentId: string) => LaterAgentLook | undefined {
  const agents = new Map(useAgentRowsOf(writtenByAgents(rows)).map((agent) => [agent.id, agent]));

  return (agentId) => {
    const agent = agents.get(agentId);

    return agent === undefined
      ? undefined
      : { harness: providerOf(agent.model), face: agent.face ?? undefined };
  };
}

export function LaterScreen() {
  const router = useRouter();
  const onOwnTab = useOnOwnTab();
  const pictureOf = useMemberPictures();
  const now = useMinute();
  const [sectionsOpen, setSectionsOpen] = useState(LATER_SECTIONS_OPEN_AT_FIRST);

  const open = (row: LaterShownRow) => {
    const route = laterOpens(row.subject);

    if (route !== undefined) router.push(onOwnTab(route));
  };

  const later = useLater(open);
  const agentOf = useLaterAgents(later.rows);
  const reading = later.standing === HELD_STANDING.NEVER;
  const failed = later.standing === HELD_STANDING.NEVER_FAILED;

  const sections = LATER_SECTIONS.map((section) => ({
    section,
    rows: laterList(later.rows, section, now).items,
  })).filter(({ rows }) => rows.length > 0);

  const fold = (section: LaterSection, folded: boolean) =>
    setSectionsOpen((held) => ({ ...held, [section]: !folded }));

  const empty = failed ? (
    <EmptyState
      title={LATER_LIST_WORDS.NOT_READ}
      symbol={GLYPH.FAILED}
      readFailed
      retry={later.retry}
    />
  ) : reading ? (
    <EmptyState title={LATER_LIST_WORDS.READING} symbol={GLYPH.LATER} loading />
  ) : sections.length === 0 ? (
    <EmptyState title={LATER_LIST_WORDS.EMPTY} symbol={GLYPH.LATER} />
  ) : undefined;

  const byId = new Map(later.rows.map((row) => [row.id, row]));

  return (
    <>
      <Stack.Screen options={SCREEN_OPTIONS} />
      <Screen>
        <RowList
          look={LIST_LOOK.PLAIN}
          empty={empty}
          onRefresh={later.retry}
          onSelect={(id) => {
            const row = byId.get(id);

            if (row !== undefined) open(row);
          }}
        >
          {sections.map(({ section, rows }) => (
            <ListSection
              key={section}
              title={LATER_SECTION_LABEL[section]}
              count={rows.length}
              foldable
              folded={!sectionsOpen[section]}
              onFold={(folded) => fold(section, folded)}
            >
              <RowForEach data={rows} keyOf={laterKey}>
                {(row) => {
                  const swipes = later.rowSwipes(row);

                  return (
                    <LaterRow
                      id={row.id}
                      subject={row.subject}
                      savedAt={row.savedAt}
                      remindAt={row.remindAt}
                      pictureOf={pictureOf}
                      agentOf={agentOf}
                      menu={later.rowMenu(row)}
                      leadingActions={swipes.leading}
                      trailingActions={swipes.trailing}
                    />
                  );
                }}
              </RowForEach>
            </ListSection>
          ))}
        </RowList>
      </Screen>
      {later.sheet}
    </>
  );
}
