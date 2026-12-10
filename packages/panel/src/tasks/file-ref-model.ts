import { fileName } from "@repo/features/code-ref-words";

export function fileFolder(path: string): string | undefined {
  return path.slice(0, -fileName(path).length - 1) || undefined;
}
