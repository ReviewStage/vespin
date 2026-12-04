import {
  SHARE_KIND_HEADING,
  SHARE_NEW_TASK_ID,
  SHARE_PAGE_WORDS,
  shareDestinationName,
  shareSections,
  shareToLabel,
} from "@repo/features/ios-share-page-model";
import {
  SHARE_DESTINATION_KIND,
  type ShareDestination,
  type ShareDestinations,
} from "@repo/features/ios-share-wire";
import {
  AGENT_ROW_STATE,
  AgentRow,
  AskNote,
  COMPOSER_LOOK,
  Composer,
  type ComposerPills,
  EmptyState,
  GLYPH,
  GlassDock,
  type Glyph,
  glyphSymbol,
  LEAD_COLUMN,
  LIST_LOOK,
  ListRow,
  ListSection,
  MENU_CHIP_LOOK,
  MenuChip,
  PlaceRow,
  RowList,
  Screen,
  TaskRow,
  THREAD_ROW_LOOK,
  useColors,
} from "@repo/ui-native";
import { Stack } from "expo-router";
import { useMemo, useState } from "react";

export const SHARE_PAGE_TEST_ID = {
  FIELD: "share-field",
  ADD: "share-add",
  TO: "share-to",
} as const;

const KIND_GLYPH = {
  [SHARE_DESTINATION_KIND.MANAGER]: GLYPH.AGENT,
  [SHARE_DESTINATION_KIND.AGENT]: GLYPH.AGENT,
  [SHARE_DESTINATION_KIND.THREAD]: GLYPH.INBOX,
  [SHARE_DESTINATION_KIND.TASK]: GLYPH.TASK,
} as const;

interface Ticked {
  readonly id: string;
  readonly name: string;
  readonly glyph: Glyph;
}

function ShareBar({
  onSearch,
  onCancel,
}: {
  readonly onSearch: (words: string) => void;
  readonly onCancel: () => void;
}) {
  const colors = useColors();

  const options = useMemo(
    () => ({
      headerShown: true,
      title: SHARE_PAGE_WORDS.TITLE,
      headerTintColor: colors.TEXT,
      headerShadowVisible: false,
      contentStyle: { backgroundColor: colors.GROUND },
    }),
    [colors],
  );

  return (
    <>
      <Stack.Screen options={options}>
        <Stack.SearchBar
          placeholder={SHARE_PAGE_WORDS.SEARCH}
          placement="stacked"
          allowToolbarIntegration={false}
          onChangeText={(event) => onSearch(event.nativeEvent.text)}
          onCancelButtonPress={() => onSearch("")}
        />
      </Stack.Screen>
      <Stack.Toolbar placement="left">
        <Stack.Toolbar.Button
          icon={glyphSymbol(GLYPH.CLOSE)}
          accessibilityLabel={SHARE_PAGE_WORDS.CANCEL}
          onPress={onCancel}
        >
          {SHARE_PAGE_WORDS.CANCEL}
        </Stack.Toolbar.Button>
      </Stack.Toolbar>
    </>
  );
}

function DestinationRow({ row }: { readonly row: ShareDestination }) {
  switch (row.kind) {
    case SHARE_DESTINATION_KIND.MANAGER:
      return (
        <AgentRow
          id={row.id}
          name={row.name}
          face={row.face}
          state={AGENT_ROW_STATE.REST}
          waiting={0}
        />
      );
    case SHARE_DESTINATION_KIND.AGENT:
      return (
        <AgentRow
          id={row.id}
          name={row.name}
          harness={row.harness}
          task={row.task}
          state={AGENT_ROW_STATE.REST}
          waiting={0}
        />
      );
    case SHARE_DESTINATION_KIND.THREAD:
      return (
        <ListRow
          id={row.id}
          title={row.title}
          look={THREAD_ROW_LOOK.PLACE}
          task={
            row.holderFace === undefined
              ? { name: row.holder, status: row.holderStatus }
              : { name: row.holder, manager: { face: row.holderFace, working: false } }
          }
        />
      );
    case SHARE_DESTINATION_KIND.TASK:
      return <TaskRow id={row.id} name={row.name} status={row.status} />;
  }
}

function ToChip({
  ticked,
  onUntick,
}: {
  readonly ticked: readonly Ticked[];
  readonly onUntick: (id: string) => void;
}) {
  const label = shareToLabel(ticked.map((each) => each.name));

  if (label === undefined) return null;
  const [only] = ticked;

  return (
    <MenuChip
      look={MENU_CHIP_LOOK.COMPOSER}
      symbol={ticked.length === 1 ? only?.glyph : undefined}
      label={label}
      testId={SHARE_PAGE_TEST_ID.TO}
      menu={{
        groups: [
          {
            choices: ticked.map((each) => ({
              id: each.id,
              label: each.name,
              on: true,
              onPress: () => onUntick(each.id),
            })),
          },
        ],
      }}
    />
  );
}

export interface SharePageProps {
  readonly destinations: ShareDestinations | undefined;
  readonly words: string;
  readonly onWords: (words: string) => void;
  readonly pills: ComposerPills;
  readonly holdsPictures: boolean;
  readonly initialTicked?: readonly string[] | undefined;
  readonly note?: string | undefined;
  /** Sends the words to the places ticked; whether it took them. A send that went to some places and not others hands `leftTicked` the places it did not reach: the places it reached are unticked, so a send again never goes again to a place that took it, while those it did not reach, and any ticked while it was out, stay. */
  readonly onSend: (
    to: readonly string[],
    words: string,
    leftTicked: (places: readonly string[]) => void,
  ) => boolean;
  readonly onCancel: () => void;
}

export function SharePage(props: SharePageProps) {
  const { destinations, words, onWords, pills, holdsPictures, note, onSend, onCancel } = props;
  const [search, setSearch] = useState("");
  const [chosen, setChosen] = useState<readonly string[]>(props.initialTicked ?? []);

  const togglePick = (id: string) =>
    setChosen((now) => (now.includes(id) ? now.filter((each) => each !== id) : [...now, id]));

  const rows = destinations?.rows ?? [];
  const sections = useMemo(() => shareSections(rows, search), [rows, search]);
  const searching = search.trim() !== "";

  const ticked = chosen.flatMap((id): readonly Ticked[] => {
    if (id === SHARE_NEW_TASK_ID) {
      return [{ id, name: SHARE_PAGE_WORDS.NEW_TASK, glyph: GLYPH.NEW_TASK }];
    }

    const row = rows.find((each) => each.id === id);

    return row === undefined
      ? []
      : [{ id, name: shareDestinationName(row), glyph: KIND_GLYPH[row.kind] }];
  });

  const held = ticked.length === 0;

  const nothingFound = searching && sections.kinds.length === 0;

  return (
    <>
      <ShareBar onSearch={setSearch} onCancel={onCancel} />
      <GlassDock
        bar={
          <Composer
            look={COMPOSER_LOOK.BOX}
            placeholder={SHARE_PAGE_WORDS.PLACEHOLDER}
            words={words}
            onWords={onWords}
            pills={pills}
            head={note === undefined ? undefined : <AskNote words={note} />}
            sendable={!held && holdsPictures}
            sendHeld={held}
            onSend={(sent) => {
              const to = chosen;

              return onSend(to, sent, (left) =>
                setChosen((now) => now.filter((id) => !to.includes(id) || left.includes(id))),
              );
            }}
            tools={
              <ToChip
                ticked={ticked}
                onUntick={(id) => setChosen((now) => now.filter((each) => each !== id))}
              />
            }
            testIds={{ field: SHARE_PAGE_TEST_ID.FIELD, add: SHARE_PAGE_TEST_ID.ADD }}
          />
        }
      >
        <Screen>
          <RowList
            look={LIST_LOOK.PLAIN}
            picking={{ picked: chosen, onPick: togglePick }}
            searched={search}
            empty={
              nothingFound ? (
                <EmptyState title={SHARE_PAGE_WORDS.NO_MATCH} symbol={GLYPH.SEARCH} />
              ) : undefined
            }
          >
            {searching ? null : (
              <ListSection>
                <PlaceRow
                  id={SHARE_NEW_TASK_ID}
                  symbol={GLYPH.NEW_TASK}
                  label={SHARE_PAGE_WORDS.NEW_TASK}
                />
              </ListSection>
            )}
            {sections.recent.length === 0 ? null : (
              <ListSection
                title={SHARE_PAGE_WORDS.RECENT}
                glyph={GLYPH.HISTORY}
                leadColumn={LEAD_COLUMN.ROW}
              >
                {sections.recent.map((row) => (
                  <DestinationRow key={row.id} row={row} />
                ))}
              </ListSection>
            )}
            {sections.kinds.map((section) => (
              <ListSection
                key={section.kind}
                title={SHARE_KIND_HEADING[section.kind]}
                glyph={KIND_GLYPH[section.kind]}
                leadColumn={LEAD_COLUMN.ROW}
                count={section.rows.length}
              >
                {section.rows.map((row) => (
                  <DestinationRow key={row.id} row={row} />
                ))}
              </ListSection>
            ))}
          </RowList>
        </Screen>
      </GlassDock>
    </>
  );
}
