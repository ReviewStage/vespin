import { FILE_TYPE_INK } from "@repo/brand/file-type-ink";
import { cn } from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import { FileIcon } from "lucide-react";
import { useSideBundles } from "../bundle-loader.js";

const INK_CLASS = {
  GRAY: "text-file-icon-gray",
  RED: "text-file-icon-red",
  VERMILION: "text-file-icon-vermilion",
  ORANGE: "text-file-icon-orange",
  YELLOW: "text-file-icon-yellow",
  GREEN: "text-file-icon-green",
  TEAL: "text-file-icon-teal",
  CYAN: "text-file-icon-cyan",
  BLUE: "text-file-icon-blue",
  INDIGO: "text-file-icon-indigo",
  PURPLE: "text-file-icon-purple",
  PINK: "text-file-icon-pink",
  MAUVE: "text-file-icon-mauve",
} as const;

const TYPE_INK: ReadonlyMap<string, keyof typeof INK_CLASS> = new Map(
  Object.entries(FILE_TYPE_INK),
);

const UNCOLORED_INK = "text-muted-foreground";

export function FileTypeIcon({
  name,
  className,
}: {
  name: string;
  className?: string | undefined;
}): React.JSX.Element {
  const loaded = useQuery(useSideBundles().fileTree);

  if (!loaded.isSuccess) return <FileIcon aria-hidden="true" />;
  const icon = loaded.data.fileIcon(name);
  const ink = TYPE_INK.get(icon.type);

  return (
    <svg
      className={cn(
        "file-type-icon fill-current",
        ink === undefined ? UNCOLORED_INK : INK_CLASS[ink],
        className,
      )}
      data-file-type={icon.type}
      viewBox="0 0 16 16"
      aria-hidden="true"
    >
      <use href={`#${icon.symbol}`} />
    </svg>
  );
}
