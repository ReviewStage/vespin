import { fileName } from "@repo/features/code-ref-words";
import { HoverCard, HoverCardHead, HoverCardNote } from "@repo/ui";
import { FileTypeIcon } from "./file-type-icon.js";

export function FileCard({
  path,
  repository,
  note,
}: {
  path: string;
  repository?: string | undefined;
  note?: string | undefined;
}): React.JSX.Element {
  return (
    <HoverCard data-file-card="">
      <HoverCardHead glyph={<FileTypeIcon name={fileName(path)} />} name={path} sub={repository} />
      {note === undefined ? null : <HoverCardNote>{note}</HoverCardNote>}
    </HoverCard>
  );
}
