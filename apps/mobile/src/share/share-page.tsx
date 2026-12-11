import {
  SHARE_KIND_HEADING,
  SHARE_PAGE_WORDS,
  shareDestinationName,
  shareSections,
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
  type ChipPlace,
  COMPOSER_LOOK,
  Composer,
  type ComposerPills,
  EmptyState,
  GLYPH,
  GlassDock,
  LEAD_COLUMN,
  LIST_LOOK,
  ListRow,
  ListSection,
  MENU_CHIP_LOOK,
  MenuChip,
  RowList,
  Screen,
  THREAD_ROW_LOOK,
} from "@repo/ui-native/share-sheet";
import { type ComponentType, useMemo, useState } from "react";

const SHARE_PAGE_TEST_ID = {
  FIELD: "share-field",
  ADD: "share-add",
  TO: "share-to",
} as const;

const KIND_GLYPH = {
  [SHARE_DESTINATION_KIND.MANAGER]: GLYPH.AGENT,
  [SHARE_DESTINATION_KIND.AGENT]: GLYPH.AGENT,
  [SHARE_DESTINATION_KIND.THREAD]: GLYPH.INBOX,
} as const;

const NO_ROWS: readonly ShareDestination[] = [];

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
  }
}

function destinationPlace(row: ShareDestination): ChipPlace | undefined {
  switch (row.kind) {
    case SHARE_DESTINATION_KIND.MANAGER:
      return { face: row.face };
    case SHARE_DESTINATION_KIND.AGENT:
      return { harness: row.harness };
    case SHARE_DESTINATION_KIND.THREAD:
      if (row.holderFace !== undefined) return { face: row.holderFace };

      return row.holderStatus === undefined ? undefined : { status: row.holderStatus };
  }
}

function ToChip({ picked }: { readonly picked: ShareDestination | undefined }) {
  if (picked === undefined) return null;

  return (
    <MenuChip
      look={MENU_CHIP_LOOK.COMPOSER}
      place={destinationPlace(picked)}
      label={shareDestinationName(picked)}
      testId={SHARE_PAGE_TEST_ID.TO}
    />
  );
}

export interface SharePageBarProps {
  readonly onSearch: (words: string) => void;
  readonly onCancel: () => void;
}

export interface SharePageProps {
  readonly Bar: ComponentType<SharePageBarProps>;
  readonly destinations: ShareDestinations | undefined;
  readonly words: string;
  readonly onWords: (words: string) => void;
  readonly pills: ComposerPills;
  readonly holdsPictures: boolean;
  readonly initialPicks?: readonly string[] | undefined;
  readonly held?: boolean | undefined;
  readonly note?: string | undefined;
  readonly onSend: (to: string, words: string) => boolean;
  readonly onCancel: () => void;
}

export function SharePage(props: SharePageProps) {
  const { Bar, destinations, words, onWords, pills, holdsPictures, note, onSend, onCancel } = props;
  const [search, setSearch] = useState("");
  const [chosen, setChosen] = useState<string | undefined>(undefined);

  const pick = (id: string) => {
    if (props.held !== true) setChosen(id);
  };

  const rows = destinations?.rows ?? NO_ROWS;
  const chief = destinations?.chief;
  const searching = search.trim() !== "";
  const all = useMemo(() => (chief === undefined ? rows : [chief, ...rows]), [chief, rows]);

  const sections = useMemo(
    () => shareSections(searching ? all : rows, search),
    [searching, all, rows, search],
  );

  const picked =
    chosen === undefined
      ? (props.initialPicks ?? [])
          .map((id) => all.find((each) => each.id === id))
          .find((row) => row !== undefined)
      : all.find((each) => each.id === chosen);

  const held = picked === undefined || props.held === true;

  const nothingFound = searching && sections.kinds.length === 0;

  return (
    <>
      <Bar onSearch={setSearch} onCancel={onCancel} />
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
            editable={props.held !== true}
            onSend={(sent) => (picked === undefined ? false : onSend(picked.id, sent))}
            tools={<ToChip picked={picked} />}
            testIds={{ field: SHARE_PAGE_TEST_ID.FIELD, add: SHARE_PAGE_TEST_ID.ADD }}
          />
        }
      >
        <Screen>
          <RowList
            look={LIST_LOOK.PLAIN}
            picking={{ picked: picked === undefined ? [] : [picked.id], onPick: pick }}
            searched={search}
            empty={
              nothingFound ? (
                <EmptyState title={SHARE_PAGE_WORDS.NO_MATCH} symbol={GLYPH.SEARCH} />
              ) : undefined
            }
          >
            {searching || chief === undefined ? null : (
              <ListSection leadColumn={LEAD_COLUMN.ROW}>
                <DestinationRow row={chief} />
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
