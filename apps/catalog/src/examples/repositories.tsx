import {
  GAP,
  Inline,
  NoRepositoryGlyph,
  RepositoryCard,
  RepositoryLines,
  RepositoryPicture,
  RepositoryRowMark,
} from "@repo/ui";
import type { Example } from "../example";
import { CatalogSection } from "../section";

const REACHED = [
  ...["relay", "site", "docs", "infra", "mobile", "design", "billing", "search"].map((name) => ({
    repository: `acme/${name}`,
  })),
  { repository: "labs/site", token: true },
  { repository: "labs/release-notifications-for-every-workspace", token: true },
];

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
      <CatalogSection id="repository-lines" title="A workspace's repositories, scrolling past six">
        <div className="catalog-narrow">
          <RepositoryLines
            label="Repositories agents reach"
            repositories={REACHED}
            pictures={undefined}
          />
        </div>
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
