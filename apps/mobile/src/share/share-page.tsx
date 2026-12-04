/**
 * share-page.tsx -- the share page: where a share goes, ticked in one list over the composer that holds what was shared, as Dean picked it (STAG-5328's C, Nov 27, 2026).
 *
 * One page, as a share to a few people goes in Messages, drawn in the app
 * over a kept draft and in the share sheet itself, each standing it under a
 * bar of its own (`Bar`): the list of where a share may go stands over
 * the docked composer as a pick list (`RowList`'s `picking`), so a tap
 * picks a row and several may be picked, each picked
 * row standing the copper check at its end, as Dean picked it over Select
 * mode's leading circles (Nov 28, 2026), since edit mode set the rows in past
 * their headers. New task stands first, then Recent and each kind under its
 * heading (`shareSections`), each header's glyph and title on its rows' lead
 * column and title edge (`leadColumn`), every row drawn
 * by the app's own row for its kind and read from the snapshot the app left
 * (`ios-share-wire.ts`), so it says what names the place and never a live
 * state it cannot keep current. The system's search field narrows the list.
 * The composer stands its field over a row, as a page that starts work does,
 * so its row holds the "To" capsule: the one place
 * ticked, or how many, in the ink, whose menu unticks one. What was shared
 * stands inside the field as its pills, a link as its chip and a picture as
 * its thumbnail's (`ComposerPills`), never in a block of its own. Send stands
 * held until a place is ticked, then goes once the field holds something,
 * handing the places ticked and the words to `onSend`.
 */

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
} from "@repo/ui-native/share-sheet";
import { type ComponentType, useMemo, useState } from "react";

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

/** A place a share may go, by the app's own row for its kind, with no live state the snapshot cannot keep current. */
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

/** What the page hands its bar: the search's words as they change, and the ✕. */
export interface SharePageBarProps {
  readonly onSearch: (words: string) => void;
  readonly onCancel: () => void;
}

/** What the share page is handed: its bar, where a share may go, what was shared as the composer's words and pills, and what Send and ✕ do. */
export interface SharePageProps {
  /** The bar it stands under, its title, search field and ✕: the app's stack's in the app (`StackShareBar`), and the extension's own system bar in the share sheet. */
  readonly Bar: ComponentType<SharePageBarProps>;
  /** Where a share may go, as the snapshot holds it; none where the app wrote none, when New task stands alone. */
  readonly destinations: ShareDestinations | undefined;
  readonly words: string;
  readonly onWords: (words: string) => void;
  readonly pills: ComposerPills;
  readonly holdsPictures: boolean;
  readonly initialTicked?: readonly string[] | undefined;
  /** Whether Send is held, the field read-only and the places fixed, whatever is ticked, as while a send is out, so nothing changed meanwhile is lost to it, or once the share sheet kept the share for the app. */
  readonly held?: boolean | undefined;
  /** What a send that did not go said, standing over the field; none while nothing did. */
  readonly note?: string | undefined;
  /**
   * Sends the words to the places ticked, by their ids (`SHARE_NEW_TASK_ID` for New task); whether it took them. A send that went to some places and not others hands `leftTicked` the places it did not reach: the places it reached are unticked, so a send again never goes again to a place that took it, while those it did not reach, and any ticked while it was out, stay.
   */
  readonly onSend: (
    to: readonly string[],
    words: string,
    leftTicked: (places: readonly string[]) => void,
  ) => boolean;
  readonly onCancel: () => void;
}

export function SharePage(props: SharePageProps) {
  const { Bar, destinations, words, onWords, pills, holdsPictures, note, onSend, onCancel } = props;
  const [search, setSearch] = useState("");
  const [chosen, setChosen] = useState<readonly string[]>(props.initialTicked ?? []);

  // Note that a tap on a row picks it, or takes its pick back, in the order places were picked, as a To line lists its names.
  // Note that the places stand as they were while the share is held, as while it is out or once it was kept, so the To line never names places other than those it went or was kept for.
  const pickable = props.held !== true;

  const togglePick = (id: string) => {
    if (pickable)
      setChosen((now) => (now.includes(id) ? now.filter((each) => each !== id) : [...now, id]));
  };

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

  // Note that Send is held, dimmed, until a place is ticked, as Messages holds it until a recipient is named, and lit with no words where a picture goes alone.
  const held = ticked.length === 0 || props.held === true;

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
            onSend={(sent) => {
              const to = chosen;

              // Note that only the places this send reached are unticked, so one ticked while it was out stays for the next.
              return onSend(to, sent, (left) =>
                setChosen((now) => now.filter((id) => !to.includes(id) || left.includes(id))),
              );
            }}
            tools={
              <ToChip
                ticked={ticked}
                onUntick={(id) => {
                  if (pickable) setChosen((now) => now.filter((each) => each !== id));
                }}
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
