import {
  FileTree,
  FileTreeActions,
  FileTreeCheck,
  FileTreeFile,
  FileTreeFolder,
  FileTreeIcon,
  FileTreeName,
} from "@repo/ui/file-tree";
import { FileIcon } from "@repo/ui/icons";
import { useState } from "react";
import type { Example } from "../example";
import { CatalogSection } from "../section";

function File({ path, viewed }: { path: string; viewed: boolean }): React.JSX.Element {
  const [checked, setChecked] = useState(viewed);

  return (
    <FileTreeFile path={path} dimmed={checked}>
      <FileTreeIcon>
        <FileIcon />
      </FileTreeIcon>
      <FileTreeName>{path.split("/").at(-1) ?? path}</FileTreeName>
      <FileTreeActions>
        <FileTreeCheck label="Viewed" checked={checked} onToggle={() => setChecked(!checked)}>
          2
        </FileTreeCheck>
      </FileTreeActions>
    </FileTreeFile>
  );
}

function FileTreeExample(): React.JSX.Element {
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set(["src", "src/seats"]));
  const [selected, setSelected] = useState("src/seats/count-seats.ts");

  return (
    <CatalogSection id="file-tree" title="Folders, the chosen file, and a file ticked">
      <div className="catalog-column">
        <FileTree
          label="Files"
          expanded={expanded}
          onExpandedChange={setExpanded}
          selectedPath={selected}
          onSelect={setSelected}
        >
          <FileTreeFolder path="src" name="src">
            <FileTreeFolder path="src/seats" name="seats">
              <File path="src/seats/count-seats.ts" viewed={false} />
              <File path="src/seats/seats-a-workspace-pays-for-this-month.ts" viewed />
            </FileTreeFolder>
            <FileTreeFolder path="src/invites" name="invites">
              <File path="src/invites/accept-invite.ts" viewed={false} />
            </FileTreeFolder>
          </FileTreeFolder>
          <File path="README.md" viewed={false} />
        </FileTree>
      </div>
    </CatalogSection>
  );
}

export const FILE_TREE_EXAMPLE: Example = {
  id: "file-tree",
  title: "File tree",
  Render: FileTreeExample,
};
