import { fileName } from "@repo/features/code-ref-words";
import { fileFolder } from "./file-ref-model.js";
import { FileTypeIcon } from "./file-type-icon.js";

export interface FileLook {
  readonly icon: React.JSX.Element;
  readonly label: string;
  readonly detail: string | undefined;
  readonly terms: readonly string[];
}

export function fileLook(path: string): FileLook {
  const name = fileName(path);

  return {
    icon: <FileTypeIcon name={name} />,
    label: name,
    detail: fileFolder(path),
    terms: [path],
  };
}
