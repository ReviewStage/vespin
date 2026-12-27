import { HoverCard, HoverCardHead, HoverCardNote, InlineCitation, Text } from "@repo/ui";
import type { Example } from "../example";
import { CatalogSection } from "../section";

const SOURCE = "https://react.dev/reference/react/Suspense";

function InlineCitations(): React.JSX.Element {
  return (
    <CatalogSection id="inline-citation" title="In a sentence">
      <Text>
        React sends the fallback first and replaces it once the data resolves.{" "}
        <InlineCitation
          href={SOURCE}
          card={
            <HoverCard>
              <HoverCardHead name="<Suspense>" sub="react.dev" />
              <HoverCardNote>
                Display a fallback until its children have finished loading.
              </HoverCardNote>
            </HoverCard>
          }
        >
          react.dev
        </InlineCitation>{" "}
        No extra request leaves the browser.
      </Text>
    </CatalogSection>
  );
}

export const INLINE_CITATIONS_EXAMPLE: Example = {
  id: "inline-citations",
  title: "Inline citations",
  Render: InlineCitations,
};
