import { repositoryLabel } from "@repo/features/task-list-model";
import {
  GAP,
  Inline,
  NoRepositoryGlyph,
  RepositoryCard,
  RepositoryLines,
  RepositoryName,
  RepositoryPicture,
  RepositoryRowMark,
  Stack,
} from "@repo/ui";
import type { Example } from "../example";
import { CatalogSection } from "../section";

const VIEW = [
  { repository: "acme/relay" },
  { repository: "acme/site" },
  { repository: "labs/site" },
  { repository: null },
] as const;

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
      <CatalogSection id="repository-names" title="Named in a line, in a narrow column">
        <div className="catalog-narrow">
          <Stack gap={GAP.CONTROL}>
            {VIEW.map(({ repository }) => (
              <RepositoryName
                key={repository ?? "none"}
                repository={repository}
                label={repository === null ? undefined : repositoryLabel(repository, VIEW)}
                pictures={undefined}
              />
            ))}
            <RepositoryName
              repository="acme/release-notifications-for-every-workspace"
              pictures={undefined}
            />
          </Stack>
        </div>
      </CatalogSection>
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
