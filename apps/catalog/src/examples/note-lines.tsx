import { PRODUCT_NAME } from "@repo/features/product-name";
import {
  ArrowRightIcon,
  CarryOnLine,
  CompactedLine,
  FolderFallbackLine,
  INLINE_REF_LOOK,
  InlineRef,
  MovedLine,
  NewSessionLine,
  NOTE_LINE_LOOK,
  NoteLine,
  UserIcon,
} from "@repo/ui";
import type { Example } from "../example";
import { CatalogSection } from "../section";

const CARRY_ON_SENT =
  `From ${PRODUCT_NAME}: your previous turn was interrupted before it ended: your run stopped answering before the turn ended. ` +
  "Nothing was sent to you meanwhile. Whatever that turn had under way may be half done: " +
  "check the state of your work first, your files, your branch, and any command or background task it had running, " +
  "then carry on from where it stopped. " +
  "If your sandbox expired meanwhile, you are on a fresh one: files you had not pushed to your branch were lost with the old one, " +
  "so rebuild what your branch lacks before you go on. " +
  "If it had finished, say so and end your turn.";

function press(): void {}

function NoteLines(): React.JSX.Element {
  return (
    <>
      <CatalogSection id="note-line-centered" title="Centered">
        <div className="catalog-frame">
          <NoteLine>Nothing matches.</NoteLine>
        </div>
      </CatalogSection>
      <CatalogSection id="note-line-status" title="Centered, announced">
        <div className="catalog-frame">
          <NoteLine status>Loading the task’s agents</NoteLine>
        </div>
      </CatalogSection>
      <CatalogSection id="note-line-list" title="List">
        <div className="catalog-frame">
          <NoteLine look={NOTE_LINE_LOOK.LIST}>No shells.</NoteLine>
        </div>
      </CatalogSection>
      <CatalogSection id="note-line-inset" title="Inset by its container">
        <div className="catalog-frame">
          <NoteLine look={NOTE_LINE_LOOK.INSET}>Drag tasks here</NoteLine>
        </div>
      </CatalogSection>
      <CatalogSection id="note-line-rows" title="At the rows' inset">
        <div className="catalog-frame">
          <NoteLine look={NOTE_LINE_LOOK.ROWS}>No tasks yet.</NoteLine>
        </div>
      </CatalogSection>
      <CatalogSection id="note-line-selectable" title="Inset, selectable, a transcript's">
        <div className="catalog-transcript">
          <NoteLine look={NOTE_LINE_LOOK.INSET} selectable>
            Worked for 1m 18s · Today, 3:42 PM
          </NoteLine>
        </div>
      </CatalogSection>
      <CatalogSection id="note-line-trail" title="Trail, led by a glyph">
        <div className="catalog-narrow">
          <NoteLine look={NOTE_LINE_LOOK.TRAIL} glyph={<ArrowRightIcon />}>
            <span>Continued in</span>
            <InlineRef
              look={INLINE_REF_LOOK.WASH}
              glyph={<UserIcon />}
              label="Wire the invite email"
              onPress={press}
            />
            <InlineRef
              look={INLINE_REF_LOOK.WASH}
              glyph={<UserIcon />}
              label="Expire old invitations"
              onPress={press}
            />
          </NoteLine>
        </div>
      </CatalogSection>
      <CatalogSection
        id="note-line-session"
        title="A session compacted, started afresh, and moved between machines"
      >
        <div className="catalog-narrow">
          <CompactedLine notice={{ tokensBefore: 148_000 }} />
          <CompactedLine notice={{ tokensBefore: null }} />
          <NewSessionLine />
          <MovedLine to="This Mac" />
          <MovedLine to={undefined} />
          <FolderFallbackLine words="VMs unavailable on Studio: it has no hypervisor. Running in a folder there." />
        </div>
      </CatalogSection>
      <CatalogSection
        id="note-line-carry-on"
        title="A turn cut off and carried on, its words folded"
      >
        <div className="catalog-transcript">
          <CarryOnLine
            line="Interrupted when the agent stopped answering · carried on by itself"
            sent={CARRY_ON_SENT}
          />
          <CarryOnLine
            line="Lost the connection to the provider · carried on when it came back"
            sent={CARRY_ON_SENT}
          />
        </div>
      </CatalogSection>
    </>
  );
}

export const NOTE_LINES_EXAMPLE: Example = {
  id: "note-lines",
  title: "Note lines",
  Render: NoteLines,
};
