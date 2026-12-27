import { FileTree, FileTreeFile, FileTreeFolder } from "@repo/ui";
import { FileIcon } from "@repo/ui/icons";
import { useState } from "react";
import type { Example } from "../example";
import { CatalogSection } from "../section";

const FILES = ["seat-count.ts", "seat-picker-with-a-long-name.tsx"] as const;

function ChangedFiles(): React.JSX.Element {
  const [open, setOpen] = useState(true);
  const [current, setCurrent] = useState<string>(FILES[0]);
  const [viewed, setViewed] = useState(false);

  return (
    <FileTree>
      <FileTreeFolder name="packages/seats/src" open={open} onOpenChange={setOpen}>
        {FILES.map((name) => (
          <FileTreeFile
            key={name}
            name={name}
            icon={<FileIcon />}
            current={name === current}
            detail="+12"
            marks="2"
            end="M"
            onPress={() => setCurrent(name)}
          />
        ))}
      </FileTreeFolder>
      <FileTreeFile
        name="README.md"
        icon={<FileIcon />}
        current={current === "README.md"}
        check={{ label: "Viewed", checked: viewed, onToggle: () => setViewed((was) => !was) }}
        onPress={() => setCurrent("README.md")}
      />
    </FileTree>
  );
}

function FileTrees(): React.JSX.Element {
  return (
    <CatalogSection id="file-tree-changed" title="Changed files">
      <div className="catalog-narrow">
        <ChangedFiles />
      </div>
    </CatalogSection>
  );
}

export const FILE_TREE_EXAMPLE: Example = {
  id: "file-tree",
  title: "File tree",
  Render: FileTrees,
};
