import { ContextLines, List, ListRow, SearchMatch } from "@repo/ui";
import type { Example } from "../example";
import { CatalogSection } from "../section";

function SearchMatches(): React.JSX.Element {
  return (
    <>
      <CatalogSection id="search-match" title="In a line">
        <div className="catalog-frame">
          Change the <SearchMatch>theme</SearchMatch> of the window
        </div>
      </CatalogSection>
      <CatalogSection id="search-match-context" title="With the lines around it">
        <List label="Messages found">
          <ListRow
            title="Ada Lovelace"
            description={
              <ContextLines
                before="The release pipeline went red twice overnight."
                after="I'll rerun the suite once they're cleared."
              >
                Clear the <SearchMatch>flaky</SearchMatch> tests before the pipeline runs again.
              </ContextLines>
            }
            descriptionWraps
            meta="1h"
          />
          <ListRow
            title="Release manager"
            description={
              <ContextLines after="Merging once the last check lands.">
                The pipeline went green once the <SearchMatch>flaky</SearchMatch> check was retried.
              </ContextLines>
            }
            descriptionWraps
            meta="2h"
          />
        </List>
      </CatalogSection>
    </>
  );
}

export const SEARCH_MATCHES_EXAMPLE: Example = {
  id: "search-matches",
  title: "Search matches",
  Render: SearchMatches,
};
