import {
  BUTTON_VARIANT,
  Button,
  MoreButton,
  PAGE_HEADER_END,
  PageHeader,
  PROVIDER_MARK_SIZE,
  ProviderMark,
} from "@repo/ui";
import type { Example } from "../example";
import { CatalogSection } from "../section";

function stay(): void {}

function PlanActions(): React.JSX.Element {
  return (
    <>
      <Button variant={BUTTON_VARIANT.OUTLINE} onClick={stay}>
        Share
      </Button>
      <MoreButton thing="Task" onClick={stay} />
    </>
  );
}

function PageHeaders(): React.JSX.Element {
  return (
    <>
      <CatalogSection id="page-header-plan" title="A task's title, what it is, and its acts">
        <PageHeader
          title="Launch checklist"
          description="A task in the platform workspace."
          actions={<PlanActions />}
        />
      </CatalogSection>
      <CatalogSection id="page-header-settings" title="A quiet Reset ends on the content's edge">
        <PageHeader
          title="Settings"
          actions={
            <Button variant={BUTTON_VARIANT.QUIET} onClick={stay}>
              Reset
            </Button>
          }
          end={PAGE_HEADER_END.WORDS}
        />
      </CatalogSection>
      <CatalogSection id="page-header-mark" title="An app's logo stands before its name">
        <PageHeader
          title="Gmail"
          mark={<ProviderMark provider="gmail" size={PROVIDER_MARK_SIZE.TILE} />}
          description="Agents can read your mail and write drafts."
          actions={<Button onClick={stay}>Connect</Button>}
        />
      </CatalogSection>
      <CatalogSection id="page-header-narrow" title="A long title wraps its acts under it">
        <div className="catalog-narrow">
          <PageHeader title="Quarterly review of the onboarding funnel" actions={<PlanActions />} />
        </div>
      </CatalogSection>
    </>
  );
}

export const PAGE_HEADER_EXAMPLE: Example = {
  id: "page-header",
  title: "Page header",
  Render: PageHeaders,
};
