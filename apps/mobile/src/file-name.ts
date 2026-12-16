const PATH_PARTS = /[/\\:]/gu;

const DOTS_ALONE = /^\.*$/u;

export function fileSafeName(name: string, fallback: string): string {
  const trimmed = name.replace(PATH_PARTS, "_").trim();

  return DOTS_ALONE.test(trimmed) ? fallback : trimmed;
}
