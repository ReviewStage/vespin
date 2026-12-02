import { PRODUCT_NAME } from "@repo/features/product-name";
import {
  AttachmentChip,
  BUTTON_VARIANT,
  Button,
  CallComposerControls,
  COMPOSER_ELEMENT,
  COMPOSER_LOOK,
  COMPOSER_SEND_TONE,
  ComposerBody,
  ComposerFoot,
  ComposerFootNote,
  ComposerFootSkeleton,
  ComposerFrame,
  type ComposerLook,
  GAP,
  IconButton,
  SKELETON_KIND,
  Skeleton,
  Stack,
  TEXT_ELEMENT,
  TEXT_TONE,
  TEXT_VARIANT,
  Text,
} from "@repo/ui";
import { AtSign, GLYPH, Mic } from "@repo/ui/icons";
import { UNREPORTED } from "@repo/ui/reported-failure";
import type { ComponentProps, ReactNode } from "react";
import { CATALOG_FAILURE } from "../catalog-failure";
import type { Example } from "../example";
import { CatalogSection } from "../section";

/**
 * composer-foots.tsx -- a message box's foot in each state: empty, with its
 * Send unavailable; an unfinished answer's, its Send refusing a press and
 * saying what is missing; holding files, which stand over its words; near its limit, the counter showing;
 * sending; Stop in the send's place, and stopping; with a cut paste's note,
 * a refused send's Retry, and a closed box's mend under its note; dictating;
 * an agent's Talk in Send's place while the box is empty, Send once it holds
 * words or files, Stop while a turn runs, and Talk with no OpenAI API key;
 * in a call, wide and narrow; then at a
 * field's and a bare frame's inset, and still loading.
 */

const ignore = () => undefined;

/** How many characters the catalog's boxes take. */
const LIMIT = 4000;

/** A synthetic picture drawn in place, so the catalog renders offline. */
const PICTURE = `data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 48"><defs><linearGradient id="g" x2="1" y2="1"><stop offset="0" stop-color="#7aa7f4"/><stop offset="1" stop-color="#3d5ac8"/></linearGradient></defs><rect width="64" height="48" fill="url(#g)"/><path d="M0 40l18-14 12 10 14-12 20 16v8H0z" fill="#fff8"/></svg>',
)}`;

/** The tools at a box's start: attach, mention, skill. */
function Tools(): React.JSX.Element {
  return (
    <>
      <IconButton label="Attach files" icon={<GLYPH.ADD />} onClick={ignore} />
      <IconButton label="Mention" icon={<AtSign />} onClick={ignore} />
      <IconButton label="Use a skill" icon={<GLYPH.SKILL />} onClick={ignore} />
    </>
  );
}

/** A box's words, under its `files` where it holds any, over its foot, at `look`. */
function Box({
  look = COMPOSER_LOOK.CARD,
  words,
  files,
  ...foot
}: Partial<ComponentProps<typeof ComposerFoot>> & {
  look?: ComposerLook;
  words: string;
  files?: ReactNode;
}): React.JSX.Element {
  return (
    <ComposerFrame
      as={COMPOSER_ELEMENT.FORM}
      look={look}
      onSubmit={(event) => event.preventDefault()}
    >
      <ComposerBody files={files}>
        <div className="catalog-composer">
          <Text tone={TEXT_TONE.MUTED}>{words}</Text>
        </div>
      </ComposerBody>
      <ComposerFoot
        tools={<Tools />}
        actions={<IconButton label="Dictate" icon={<Mic />} onClick={ignore} />}
        send={{ label: "Send", empty: false }}
        {...foot}
      />
    </ComposerFrame>
  );
}

/** A call's controls, as an agent's box shows them in Dictate's place while a call into it stands, with no status beside them. */
function InCall(): React.JSX.Element {
  return (
    <CallComposerControls
      microphone={{ muted: false, onPress: ignore }}
      speaker={{ muted: false, onPress: ignore }}
      onEnd={ignore}
    />
  );
}

/** A box still loading: its foot's placeholders, a tool's and a press's, and the send's disc. */
function BoxSkeleton(): React.JSX.Element {
  return (
    <ComposerFrame look={COMPOSER_LOOK.CARD}>
      <ComposerFootSkeleton
        tools={<Skeleton kind={SKELETON_KIND.CIRCLE} />}
        actions={<Skeleton kind={SKELETON_KIND.CONTROL} />}
      />
    </ComposerFrame>
  );
}

function ComposerFoots(): React.JSX.Element {
  return (
    <>
      <CatalogSection id="composer-foot-states" title="States">
        <div className="catalog-column">
          <Stack gap={GAP.FIELD}>
            <Box
              words={`Ask ${PRODUCT_NAME} to change something`}
              send={{ label: "Send", empty: true }}
            />
            <Box
              words="Add a note"
              send={{
                label: "Send",
                empty: true,
                refuses: { onRefused: ignore, words: "Fill in Invites a member may send a day." },
              }}
            />
            {/* A send that turns something away, in words and in the danger ink: a denial's note. */}
            <Box
              words="Not on the production database."
              send={{ label: "Deny", empty: false, inWords: true, tone: COMPOSER_SEND_TONE.DANGER }}
            />
            <Box
              words="Here are the two screens."
              files={
                <>
                  <AttachmentChip
                    name="inbox.png"
                    image={PICTURE}
                    icon={<GLYPH.FILE />}
                    onRemove={ignore}
                  />
                  <AttachmentChip name="plan.pdf" icon={<GLYPH.FILE />} onRemove={ignore} />
                </>
              }
            />
            <Box
              words="A long message, near the box's limit."
              counter={{ length: 3420, limit: LIMIT }}
            />
            <Box
              words="Sending this one."
              send={{ label: "Send", empty: false, busy: true, busyLabel: "Sending" }}
            />
            <Box
              words="Ask to make changes"
              send={{ label: "Send", empty: true }}
              stop={{ label: "Stop", onStop: ignore }}
            />
            <Box
              words="Ask to make changes"
              send={{ label: "Send", empty: true }}
              stop={{ label: "Stop", onStop: ignore, busy: true, busyLabel: "Stopping…" }}
            />
          </Stack>
        </div>
      </CatalogSection>
      <CatalogSection id="composer-foot-notes" title="Notes">
        <div className="catalog-column">
          <Stack gap={GAP.FIELD}>
            <Box
              words="The start of a long paste."
              counter={{ length: LIMIT, limit: LIMIT }}
              notes={[
                {
                  words: "Only the first 4,000 characters were pasted.",
                  failure: UNREPORTED.INPUT,
                },
              ]}
            />
            <Box
              words="Can you take a look?"
              notes={[
                {
                  words: "The message could not be sent.",
                  onRetry: ignore,
                  failure: CATALOG_FAILURE,
                },
              ]}
            />
            <Box
              words=""
              send={{ label: "Send", empty: true, held: true }}
              notes={[
                {
                  failure: CATALOG_FAILURE,
                  words: "The agent takes no more messages.",
                  mends: (
                    <Button variant={BUTTON_VARIANT.OUTLINE} onClick={ignore}>
                      Continue in new agent
                    </Button>
                  ),
                },
              ]}
            />
            {/* Two parts of the box each say their own: a file the box refused beside an answer the Inbox turned away. */}
            <Box
              words="Here's the log."
              notes={[
                { words: "The agent is archived.", failure: CATALOG_FAILURE },
                { words: "trace.bin isn't a file the box takes.", failure: UNREPORTED.INPUT },
              ]}
            />
            {/* A field-only box has no foot, so its note stands alone under the field. */}
            <ComposerFootNote
              note={{
                words: "Only the first 8,000 characters were pasted.",
                failure: UNREPORTED.INPUT,
              }}
            />
          </Stack>
        </div>
      </CatalogSection>
      <CatalogSection id="composer-foot-dictating" title="Dictating">
        <div className="catalog-column">
          <Stack gap={GAP.FIELD}>
            <Box
              words="Dictating…"
              strip={
                <Text as={TEXT_ELEMENT.SPAN} variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED}>
                  Listening · 0:04
                </Text>
              }
            />
          </Stack>
        </div>
      </CatalogSection>
      <CatalogSection id="composer-foot-talk" title="Talk in Send's place">
        <div className="catalog-column">
          <Stack gap={GAP.FIELD}>
            <Box
              words="Ask for a follow up"
              send={{ label: "Send", empty: true }}
              talk={{ onPress: ignore }}
            />
            <Box
              words="Run the tests again"
              send={{ label: "Send", empty: false }}
              talk={{ onPress: ignore }}
            />
            <Box
              words="Ask for a follow up"
              files={<AttachmentChip name="plan.pdf" icon={<GLYPH.FILE />} onRemove={ignore} />}
              send={{ label: "Send", empty: false }}
              talk={{ onPress: ignore }}
            />
            <Box
              words="Ask for a follow up"
              send={{ label: "Send", empty: true }}
              stop={{ label: "Stop", onStop: ignore }}
              talk={{ onPress: ignore }}
            />
            <Box
              words="Ask for a follow up"
              send={{ label: "Send", empty: true }}
              talk={{ keyMissing: true, onPress: ignore }}
            />
          </Stack>
        </div>
      </CatalogSection>
      <CatalogSection id="composer-foot-call" title="In a call, at 600px and 360px">
        <Stack gap={GAP.FIELD}>
          <div style={{ width: 600 }}>
            <Box words={`Ask ${PRODUCT_NAME} while you talk…`} actions={<InCall />} />
          </div>
          <div style={{ width: 360 }}>
            <Box words="A narrow box" actions={<InCall />} />
          </div>
        </Stack>
      </CatalogSection>
      <CatalogSection id="composer-foot-looks" title="Looks">
        <div className="catalog-column">
          <Stack gap={GAP.FIELD}>
            <Box look={COMPOSER_LOOK.FIELD} words="Reply" send={{ label: "Reply", empty: true }} />
            <Box
              look={COMPOSER_LOOK.BARE}
              words="Comment"
              send={{ label: "Comment", empty: false }}
            />
            <BoxSkeleton />
          </Stack>
        </div>
      </CatalogSection>
    </>
  );
}

export const COMPOSER_FOOTS_EXAMPLE: Example = {
  id: "composer-foots",
  title: "Composer foots",
  Render: ComposerFoots,
};
