import { PRODUCT_NAME } from "@repo/features/product-name";
import {
  Attachments,
  BUTTON_VARIANT,
  Button,
  COMPOSER_ELEMENT,
  COMPOSER_LOOK,
  COMPOSER_SEND_TONE,
  ComposerBody,
  ComposerFoot,
  ComposerFootNote,
  ComposerFrame,
  type ComposerLook,
  GAP,
  IconButton,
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
import { PICTURE } from "./fixture-pictures";
import { SampleAttachment } from "./sample-attachment";

const ignore = () => undefined;

const LIMIT = 4000;

function Tools(): React.JSX.Element {
  return (
    <>
      <IconButton label="Attach files" icon={<GLYPH.ADD />} onClick={ignore} />
      <IconButton label="Mention" icon={<AtSign />} onClick={ignore} />
      <IconButton label="Use a skill" icon={<GLYPH.SKILL />} onClick={ignore} />
    </>
  );
}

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
            <Box
              words="Not on the production database."
              send={{ label: "Deny", empty: false, inWords: true, tone: COMPOSER_SEND_TONE.DANGER }}
            />
            <Box
              words="Here are the two screens."
              files={
                <Attachments label="Attached pictures">
                  <SampleAttachment
                    data={{ name: "inbox.png", image: PICTURE }}
                    onRemove={ignore}
                  />
                  <SampleAttachment
                    data={{ name: "thread.png", image: PICTURE }}
                    onRemove={ignore}
                  />
                </Attachments>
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
            <Box
              words="Here's the log."
              notes={[
                { words: "The agent is archived.", failure: CATALOG_FAILURE },
                { words: "trace.bin isn't a file the box takes.", failure: UNREPORTED.INPUT },
              ]}
            />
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
      <CatalogSection id="composer-foot-looks" title="Looks">
        <div className="catalog-column">
          <Stack gap={GAP.FIELD}>
            <Box look={COMPOSER_LOOK.FIELD} words="Reply" send={{ label: "Reply", empty: true }} />
            <Box
              look={COMPOSER_LOOK.BARE}
              words="Comment"
              send={{ label: "Comment", empty: false }}
            />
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
