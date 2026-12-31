import {
  GAP,
  Inline,
  NoRepositoryGlyph,
  RepositoryCard,
  RepositoryPicture,
  RepositoryRowMark,
} from "@repo/ui";
import type { Example } from "../example";
import { CatalogSection } from "../section";

function Repositories(): React.JSX.Element {
  return (
    <>
      <CatalogSection id="repository-glyphs" title="In a glyph's slot: picture, no repository">
        <Inline gap={GAP.CONTROL}>
          <RepositoryPicture repository="acme/relay" pictures={undefined} />
          <NoRepositoryGlyph />
        </Inline>
      </CatalogSection>
      <CatalogSection
        id="repository-row-marks"
        title="A settings row's mark: picture, no repository"
      >
        <Inline gap={GAP.CONTROL}>
          <RepositoryRowMark repository="acme/relay" pictures={undefined} />
          <RepositoryRowMark repository={null} pictures={undefined} />
        </Inline>
      </CatalogSection>
      <CatalogSection id="repository-card" title="Card">
        <RepositoryCard repository="acme/relay" pictures={undefined} />
      </CatalogSection>
    </>
  );
}

export const REPOSITORIES_EXAMPLE: Example = {
  id: "repositories",
  title: "Repositories",
  Render: Repositories,
};
