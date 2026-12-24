import {
  BREADCRUMB_POPUP,
  BreadcrumbBar,
  Breadcrumbs,
  FolderIcon,
  GAP,
  Stack,
  UserIcon,
} from "@repo/ui";
import { useState } from "react";
import type { Example } from "../example";
import { CatalogSection } from "../section";

const REPOSITORY = "acme/relay";
const FOLDERS = ["packages", "db"] as const;
const FILE = "accept-invite.ts";

function FilePath(): React.JSX.Element {
  const [open, setOpen] = useState<number | undefined>(undefined);
  const names = [REPOSITORY, ...FOLDERS, FILE];

  return (
    <BreadcrumbBar>
      <Breadcrumbs
        label="Path"
        crumbs={names.map((label, at) => ({
          label,
          current: at === names.length - 1,
          popup: BREADCRUMB_POPUP.DIALOG,
          expanded: open === at,
          onPress: () => setOpen(open === at ? undefined : at),
        }))}
      />
    </BreadcrumbBar>
  );
}

const DEEP_PATH = [
  REPOSITORY,
  "packages",
  "members",
  "src",
  "a-folder-whose-name-runs-on-well-past-its-room",
  "accept-invite.ts",
] as const;

function DeepPath(): React.JSX.Element {
  return (
    <BreadcrumbBar>
      <Breadcrumbs
        label="Path"
        crumbs={DEEP_PATH.map((label, at) => ({
          label,
          current: at === DEEP_PATH.length - 1,
          onPress: () => undefined,
        }))}
      />
    </BreadcrumbBar>
  );
}

function BreadcrumbsExample(): React.JSX.Element {
  return (
    <>
      <CatalogSection id="breadcrumbs-bar" title="A bar's path, wide, narrow, and narrowest">
        <Stack gap={GAP.CONTROL}>
          <div className="catalog-crumb-bar">
            <FilePath />
          </div>
          <div className="catalog-crumb-bar catalog-crumb-bar-narrow">
            <FilePath />
          </div>
          <div className="catalog-crumb-bar catalog-crumb-bar-narrowest">
            <FilePath />
          </div>
        </Stack>
      </CatalogSection>
      <CatalogSection id="breadcrumbs-deep" title="A deep path, its middle folded into a menu">
        <Stack gap={GAP.CONTROL}>
          <div className="catalog-crumb-bar">
            <DeepPath />
          </div>
          <div className="catalog-crumb-bar catalog-crumb-bar-narrow">
            <DeepPath />
          </div>
          <div className="catalog-crumb-bar catalog-crumb-bar-narrowest">
            <DeepPath />
          </div>
        </Stack>
      </CatalogSection>
      <CatalogSection id="breadcrumbs-long" title="Long names cut short">
        <div className="catalog-crumb-bar catalog-crumb-bar-narrow">
          <BreadcrumbBar>
            <Breadcrumbs
              label="Path"
              crumbs={[
                { label: "an-organization-with-a-long-name/a-repository-named-at-length" },
                { label: "a-folder-whose-name-runs-on" },
                { label: "a-file-whose-name-runs-on-past-its-bar.ts", current: true },
              ]}
            />
          </BreadcrumbBar>
        </div>
      </CatalogSection>
      <CatalogSection id="breadcrumbs-glyphs" title="Crumbs wearing a glyph">
        <div className="catalog-crumb-bar">
          <BreadcrumbBar>
            <Breadcrumbs
              label="Path"
              crumbs={[
                { label: "Ship the invite flow", icon: <FolderIcon />, onPress: () => undefined },
                { label: "Fix the double invite", icon: <UserIcon />, onPress: () => undefined },
              ]}
            />
          </BreadcrumbBar>
        </div>
      </CatalogSection>
      <CatalogSection id="breadcrumbs-title" title="A toolbar's heading, drawn and folded">
        <Stack gap={GAP.CONTROL}>
          <Breadcrumbs
            label="Path"
            crumbs={[
              { label: "Issues", icon: <FolderIcon />, onPress: () => undefined },
              { label: "REL-128", current: true },
            ]}
          />
          <div className="catalog-folded catalog-column">
            <Breadcrumbs
              label="Path"
              crumbs={[
                { label: "Issues", icon: <FolderIcon />, onPress: () => undefined },
                {
                  label: "Members who accept an invite twice land in the workspace twice",
                  current: true,
                },
              ]}
            />
          </div>
        </Stack>
      </CatalogSection>
    </>
  );
}

export const BREADCRUMBS_EXAMPLE: Example = {
  id: "breadcrumbs",
  title: "Breadcrumbs",
  Render: BreadcrumbsExample,
};
