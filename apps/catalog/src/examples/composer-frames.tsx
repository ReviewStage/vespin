import { PRODUCT_NAME } from "@repo/features/product-name";
import {
  BUTTON_VARIANT,
  COMPOSER_ELEMENT,
  COMPOSER_LOOK,
  ComposerFieldRoom,
  ComposerFrame,
  ComposerInputLoading,
  type ComposerLook,
  ComposerPlaceholder,
  ComposerSuggestion,
  GAP,
  IconButton,
  Inline,
  JUSTIFY,
  PlusIcon,
  Stack,
  SUBMIT_STATE,
  TEXT_TONE,
  Text,
  UnopenedComposerField,
} from "@repo/ui";
import type { Example } from "../example";
import { CatalogSection } from "../section";

const ignore = () => undefined;

function Box({
  look,
  dropping = false,
  invalid = false,
}: {
  look: ComposerLook;
  dropping?: boolean;
  invalid?: boolean;
}): React.JSX.Element {
  return (
    <ComposerFrame
      as={COMPOSER_ELEMENT.FORM}
      look={look}
      dropping={dropping}
      invalid={invalid}
      onSubmit={(event) => event.preventDefault()}
    >
      <div className="catalog-composer">
        <Stack gap={GAP.CONTROL}>
          <Text tone={TEXT_TONE.MUTED}>Ask {PRODUCT_NAME} to change something</Text>
          <Inline justify={JUSTIFY.BETWEEN}>
            <IconButton label="Attach files" icon={<PlusIcon />} onClick={ignore} />
            <IconButton
              label="Send"
              variant={BUTTON_VARIANT.INK}
              submit={SUBMIT_STATE.READY}
              onClick={ignore}
            />
          </Inline>
        </Stack>
      </div>
    </ComposerFrame>
  );
}

function ComposerFrames(): React.JSX.Element {
  return (
    <>
      <CatalogSection id="composer-looks" title="Looks">
        <div className="catalog-column">
          <Stack gap={GAP.FIELD}>
            {Object.values(COMPOSER_LOOK).map((look) => (
              <Box key={look} look={look} />
            ))}
          </Stack>
        </div>
      </CatalogSection>
      <CatalogSection id="composer-dropping" title="Files dragged over it">
        <div className="catalog-column">
          <Box look={COMPOSER_LOOK.CARD} dropping />
        </div>
      </CatalogSection>
      <CatalogSection id="composer-stand-in" title="Unopened, until focused">
        <div className="catalog-column">
          <ComposerFrame look={COMPOSER_LOOK.INPUT}>
            <div className="catalog-composer">
              <UnopenedComposerField
                label="Reply"
                placeholder="Reply to the agent"
                onOpen={ignore}
              />
            </div>
          </ComposerFrame>
        </div>
      </CatalogSection>
      <CatalogSection id="composer-loading" title="Its editor still loading">
        <div className="catalog-column">
          <ComposerFrame look={COMPOSER_LOOK.INPUT}>
            <ComposerFieldRoom>
              <ComposerPlaceholder>Reply to the agent</ComposerPlaceholder>
              <ComposerInputLoading />
            </ComposerFieldRoom>
          </ComposerFrame>
        </div>
      </CatalogSection>
      <CatalogSection id="composer-suggestion" title="A suggested reply">
        <div className="catalog-column">
          <ComposerFrame look={COMPOSER_LOOK.INPUT}>
            <ComposerFieldRoom suggesting>
              <ComposerSuggestion id="catalog-composer-suggestion">
                Yes, merge it once CI is green.
              </ComposerSuggestion>
              <ComposerInputLoading />
            </ComposerFieldRoom>
          </ComposerFrame>
        </div>
      </CatalogSection>
      <CatalogSection id="composer-invalid" title="Stopping its form">
        <div className="catalog-column">
          <Box look={COMPOSER_LOOK.INPUT} invalid />
        </div>
      </CatalogSection>
    </>
  );
}

export const COMPOSER_FRAMES_EXAMPLE: Example = {
  id: "composer-frames",
  title: "Composer frames",
  Render: ComposerFrames,
};
