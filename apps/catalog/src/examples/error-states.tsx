import { PRODUCT_NAME } from "@repo/features/product-name";
import {
  ERROR_STATE_PLACEMENT,
  ERROR_STATE_TIME,
  ErrorState,
  GAP,
  Inline,
  RetryButton,
  RetryRowLabel,
  ServiceReached,
  TEXT_BUTTON_LINES,
  TEXT_BUTTON_TONE,
  Text,
  TextButton,
} from "@repo/ui";
import { ReloadState } from "@repo/ui/error-boundary";
import { UNREPORTED } from "@repo/ui/reported-failure";
import { CATALOG_FAILURE } from "../catalog-failure";
import type { Example } from "../example";
import { CatalogSection } from "../section";

function stay(): void {}

function ErrorStates(): React.JSX.Element {
  return (
    <>
      <CatalogSection id="error-state-inline" title="Among rows">
        <div className="catalog-frame">
          <ErrorState failure={CATALOG_FAILURE} onRetry={stay} title="Couldn't load your tasks.">
            The service didn't answer.
          </ErrorState>
        </div>
      </CatalogSection>
      <CatalogSection id="error-state-rows" title="At a list's rows' inset">
        <div className="catalog-frame">
          <ErrorState
            failure={CATALOG_FAILURE}
            onRetry={stay}
            placement={ERROR_STATE_PLACEMENT.ROWS}
            title="Couldn't load older tasks."
          >
            The ones above are kept.
          </ErrorState>
        </div>
      </CatalogSection>
      <CatalogSection id="error-state-centered" title="Alone in its region">
        <div className="catalog-frame catalog-reload-room">
          <ErrorState
            failure={CATALOG_FAILURE}
            placement={ERROR_STATE_PLACEMENT.CENTERED}
            onRetry={stay}
            title="Couldn't load the changes."
          >
            The service didn't answer.
          </ErrorState>
        </div>
      </CatalogSection>
      <CatalogSection id="error-state-offline" title="Alone in its region, offline">
        <div className="catalog-frame catalog-region catalog-error-region">
          <ServiceReached value={false}>
            <ErrorState
              failure={{ ...CATALOG_FAILURE, saidByConnection: true }}
              placement={ERROR_STATE_PLACEMENT.CENTERED}
              onRetry={stay}
            >
              Couldn't load the changes.
            </ErrorState>
          </ServiceReached>
        </div>
      </CatalogSection>
      <CatalogSection id="error-state-reload" title="A place that failed to draw">
        <div className="catalog-frame catalog-reload-room">
          <ReloadState failure="This window could not be shown." onReload={stay} />
        </div>
      </CatalogSection>
      <CatalogSection id="error-state-title-alone" title="A title alone">
        <div className="catalog-frame">
          <ErrorState failure={CATALOG_FAILURE} onRetry={stay} title="Couldn't load your tasks." />
        </div>
      </CatalogSection>
      <CatalogSection id="error-state-alone" title="No Try again">
        <div className="catalog-frame">
          <ErrorState failure={CATALOG_FAILURE}>This file is too large to show.</ErrorState>
        </div>
      </CatalogSection>
      <CatalogSection id="error-state-remedy" title="A remedy beside Try again">
        <div className="catalog-frame">
          <ErrorState
            failure={CATALOG_FAILURE}
            remedy={{ label: "Connect GitHub", onClick: stay }}
            onRetry={stay}
          >
            This workspace has no GitHub connected.
          </ErrorState>
        </div>
      </CatalogSection>
      <CatalogSection id="error-state-remove" title="Try again and Remove">
        <div className="catalog-frame">
          <ErrorState failure={CATALOG_FAILURE} onRetry={stay} onRemove={stay}>
            The picture could not be uploaded.
          </ErrorState>
        </div>
      </CatalogSection>
      <CatalogSection id="error-state-dismiss" title="A remedy and Dismiss">
        <div className="catalog-frame">
          <ErrorState
            failure={CATALOG_FAILURE}
            remedy={{ label: "Sign in with GitHub", onClick: stay }}
            onDismiss={stay}
          >
            GitHub needs you to sign in again before it takes this change.
          </ErrorState>
        </div>
      </CatalogSection>
      <CatalogSection id="error-state-also" title="Try again and a press of its own">
        <div className="catalog-frame">
          <ErrorState
            failure={CATALOG_FAILURE}
            onRetry={stay}
            also={
              <TextButton tone={TEXT_BUTTON_TONE.QUIET} onClick={stay}>
                Discard
              </TextButton>
            }
          >
            Your comment was not sent.
          </ErrorState>
        </div>
      </CatalogSection>
      <CatalogSection id="error-state-past" title="History of several lines, not announced">
        <div className="catalog-frame">
          <ErrorState failure={UNREPORTED.TOOL} time={ERROR_STATE_TIME.PAST}>
            {
              "Command failed with exit code 1.\nerror: pathspec 'main' did not match any file(s) known to git"
            }
          </ErrorState>
        </div>
      </CatalogSection>
      <CatalogSection id="error-state-toolbar" title="On a toolbar, short of room">
        <div className="catalog-frame catalog-error-toolbar">
          <ErrorState
            failure={CATALOG_FAILURE}
            placement={ERROR_STATE_PLACEMENT.TOOLBAR}
            remedy={{ label: "Connect GitHub", onClick: stay }}
            onRetry={stay}
          >
            {`${PRODUCT_NAME} on GitHub doesn't have access to acme/a-very-long-repository-name.`}
          </ErrorState>
        </div>
      </CatalogSection>
      <CatalogSection id="error-state-long-remedy" title="Narrow pane, long remedy">
        <div className="catalog-frame catalog-error-narrow">
          <ErrorState
            failure={CATALOG_FAILURE}
            remedy={{
              label: `Add acme/a-very-long-repository-name to ${PRODUCT_NAME} on GitHub`,
              onClick: stay,
            }}
            onRetry={stay}
          >
            {`${PRODUCT_NAME} on GitHub doesn't have access to this repository.`}
          </ErrorState>
        </div>
      </CatalogSection>
      <CatalogSection id="error-state-narrow" title="Narrow pane, long words">
        <div className="catalog-frame catalog-error-narrow">
          <ErrorState failure={CATALOG_FAILURE} onRetry={stay}>
            Couldn't load the questions your agents asked while you were away.
          </ErrorState>
        </div>
      </CatalogSection>
      <CatalogSection id="error-state-row" title="A row that is itself the retry">
        <div className="catalog-frame catalog-error-narrow">
          <TextButton lines={TEXT_BUTTON_LINES.TWO} onClick={stay}>
            <RetryRowLabel failure="Could not read older versions." />
          </TextButton>
        </div>
      </CatalogSection>
      <CatalogSection id="error-state-retry-button" title="Try again beside a failure's words">
        <div className="catalog-frame catalog-error-narrow">
          <Inline gap={GAP.CONTROL}>
            <Text>Couldn't load the agents.</Text>
            <RetryButton onRetry={stay} />
          </Inline>
        </div>
      </CatalogSection>
    </>
  );
}

export const ERROR_STATES_EXAMPLE: Example = {
  id: "error-states",
  title: "Error states",
  Render: ErrorStates,
};
