import { BUTTON_VARIANT, Button, TurnEnd } from "@repo/ui";
import { ArrowRightIcon, GLYPH } from "@repo/ui/icons";
import { CATALOG_FAILURE } from "../catalog-failure";
import type { Example } from "../example";
import { CatalogSection } from "../section";

function stay(): void {}

function TryAgain(): React.JSX.Element {
  return (
    <Button variant={BUTTON_VARIANT.OUTLINE} icon={<GLYPH.RETRY />} onClick={stay}>
      Try again
    </Button>
  );
}

function ContinueInNewAgent(): React.JSX.Element {
  return (
    <Button
      variant={BUTTON_VARIANT.OUTLINE}
      icon={<ArrowRightIcon aria-hidden="true" />}
      onClick={stay}
    >
      Continue in new agent
    </Button>
  );
}

function TurnEnds(): React.JSX.Element {
  return (
    <>
      <CatalogSection id="turn-end-try-again" title="Failed, with Try again">
        <div className="catalog-frame">
          <TurnEnd failure={CATALOG_FAILURE} press={<TryAgain />}>
            Run stopped: the sandbox or checkout failed.
          </TurnEnd>
        </div>
      </CatalogSection>
      <CatalogSection id="turn-end-continue" title="Failed, with Continue in new agent">
        <div className="catalog-frame">
          <TurnEnd failure={CATALOG_FAILURE} press={<ContinueInNewAgent />}>
            Run stopped: the agent's session ended and cannot be reached again.
          </TurnEnd>
        </div>
      </CatalogSection>
      <CatalogSection id="turn-end-remedy" title="Failed on a refused key, with Connect Claude">
        <div className="catalog-frame">
          <TurnEnd
            failure={CATALOG_FAILURE}
            press={
              <Button variant={BUTTON_VARIANT.OUTLINE} onClick={stay}>
                Connect Claude
              </Button>
            }
          >
            Run stopped: your API key was refused or cannot be read.
          </TurnEnd>
        </div>
      </CatalogSection>
      <CatalogSection id="turn-end-stopped" title="Stopped">
        <div className="catalog-frame">
          <TurnEnd>Stopped</TurnEnd>
        </div>
      </CatalogSection>
      <CatalogSection id="turn-end-narrow" title="A long failure in a narrow column">
        <div className="catalog-narrow">
          <TurnEnd failure={CATALOG_FAILURE} press={<TryAgain />}>
            Run stopped: GitHub refused or could not be reached.
          </TurnEnd>
        </div>
      </CatalogSection>
      <CatalogSection id="turn-end-centered" title="Centered, as an empty tab's column">
        <div className="catalog-frame">
          <TurnEnd failure={CATALOG_FAILURE} press={<ContinueInNewAgent />} centered>
            Run stopped: the agent never started.
          </TurnEnd>
        </div>
      </CatalogSection>
    </>
  );
}

export const TURN_ENDS_EXAMPLE: Example = {
  id: "turn-ends",
  title: "Turn ends",
  Render: TurnEnds,
};
