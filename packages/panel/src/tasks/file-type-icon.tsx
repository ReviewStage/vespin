import { FILE_TYPE_INK } from "@repo/brand/file-type-ink";
import { cn } from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import { FileIcon } from "lucide-react";
import { useSideBundles } from "../bundle-loader.js";

/**
 * file-type-icon.tsx -- a file's type as the file tree draws it: Pierre's colored icon for its name, a blank page until the tree's bundle has loaded.
 *
 * The icons ride in the file tree bundle (`../bundle-loader.ts`), loaded the
 * first time one is drawn, so the bundle every window parses carries none of
 * them; a bundle that fails to load leaves the blank page standing. Note
 * that the stand-in is a page with nothing on it rather than the task's
 * document glyph, so a file never reads as a task while the icons load. The
 * icon's color is its type's.
 */

/**
 * Each ink of the file tree's palette as the class that draws it in, which
 * a type takes by the brand's table (`@repo/brand/file-type-ink`), the one
 * the iOS app reads too.
 */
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

/** Each type's ink, by the brand's table; a type Pierre colors nowhere is none. */
const TYPE_INK: ReadonlyMap<string, keyof typeof INK_CLASS> = new Map(
  Object.entries(FILE_TYPE_INK),
);

/** The ink of a type Pierre colors nowhere. */
const UNCOLORED_INK = "text-muted-foreground";

export function FileTypeIcon({
  name,
  className,
}: {
  name: string;
  /** The place's own size and room for the icon, where it stands at a size of its own. */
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
