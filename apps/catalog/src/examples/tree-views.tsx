import { type TreeNode, TreeView } from "@repo/ui";
import { FolderIcon, FolderOpenIcon, GLYPH } from "@repo/ui/icons";
import type { Example } from "../example";
import { CatalogSection } from "../section";

const FOLDER = { icon: <FolderIcon />, openIcon: <FolderOpenIcon /> } as const;

const FILE = { icon: <GLYPH.DESCRIPTION /> } as const;

const FILES: readonly TreeNode[] = [
  {
    id: "src",
    label: "src",
    ...FOLDER,
    children: [
      {
        id: "src/invites",
        label: "invites",
        ...FOLDER,
        children: [
          { id: "src/invites/invite.ts", label: "invite.ts", meta: "+12", ...FILE },
          {
            id: "src/invites/long",
            label: "invite-that-expires-with-the-session-it-was-sent-from.test.ts",
            meta: "+48",
            ...FILE,
          },
        ],
      },
      { id: "src/app.ts", label: "app.ts", ...FILE },
    ],
  },
  { id: "empty", label: "drafts", children: [], ...FOLDER },
  { id: "locked", label: "secrets.env", disabled: true, ...FILE },
  { id: "readme", label: "README.md", ...FILE },
];

function TreeViews(): React.JSX.Element {
  return (
    <CatalogSection id="tree-view-files" title="Files">
      <div className="catalog-column">
        <TreeView
          aria-label="Files"
          items={FILES}
          defaultExpanded={["src", "src/invites", "empty"]}
          defaultSelected="src/invites/invite.ts"
        />
      </div>
    </CatalogSection>
  );
}

export const TREE_VIEWS_EXAMPLE: Example = {
  id: "tree-views",
  title: "Tree views",
  Render: TreeViews,
};
