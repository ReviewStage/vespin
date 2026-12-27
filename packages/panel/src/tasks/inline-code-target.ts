import { checkoutRelativePath } from "@repo/features/checkout-path";

export const INLINE_CODE_TARGET = {
  FILE: "file",
  WEB: "web",
} as const;

export type InlineCodeTarget =
  | {
      readonly kind: typeof INLINE_CODE_TARGET.FILE;
      readonly path: string;
      readonly line: number | undefined;
    }
  | { readonly kind: typeof INLINE_CODE_TARGET.WEB; readonly href: string };

const MAX_CHARS = 1024;

const WEB_SCHEME = /^https?:\/\//iu;

const PATH_CHARACTERS = /^[\w.\-/@+[\]()$~%:#?=&]+$/u;

const LINE_SUFFIX = /:(\d{1,7})(?::\d{1,7})?$/u;

const PATH_ONLY_CHARACTERS = /^[\w.\-/@+[\]()$~]+$/u;

const HOST_LABEL = /^[a-z\d](?:[a-z\d-]{0,61}[a-z\d])?$/iu;

const TOP_LEVEL_DOMAIN = /^[a-z]{2,24}$/iu;

const PORT = /^\d{1,5}$/u;

const EXTENSION = /^(?=[a-z\d]{0,15}[a-z])[a-z\d]{1,16}$/iu;

const BARE_NAME_EXTENSIONS: ReadonlySet<string> = new Set([
  "md",
  "mdx",
  "json",
  "jsonc",
  "yaml",
  "yml",
  "toml",
  "lock",
  "ts",
  "tsx",
  "mts",
  "cts",
  "js",
  "jsx",
  "mjs",
  "cjs",
  "css",
  "html",
  "py",
  "rb",
  "rs",
  "go",
  "swift",
  "kt",
  "java",
  "sh",
  "sql",
  "txt",
]);

function webTarget(words: string): InlineCodeTarget | undefined {
  if (WEB_SCHEME.test(words)) {
    return URL.canParse(words) ? { kind: INLINE_CODE_TARGET.WEB, href: words } : undefined;
  }

  const slash = words.indexOf("/");

  if (slash <= 0) return undefined;
  const [name = "", port, ...rest] = words.slice(0, slash).split(":");

  if (rest.length > 0 || (port !== undefined && !PORT.test(port))) return undefined;
  const labels = name.split(".");
  const last = labels.at(-1) ?? "";

  if (labels.length < 2 || !TOP_LEVEL_DOMAIN.test(last)) return undefined;

  if (!labels.every((label) => HOST_LABEL.test(label))) return undefined;
  const href = `https://${words}`;

  return URL.canParse(href) ? { kind: INLINE_CODE_TARGET.WEB, href } : undefined;
}

function fileTarget(words: string, repository: string | null): InlineCodeTarget | undefined {
  const suffix = LINE_SUFFIX.exec(words);
  const written = suffix === null ? words : words.slice(0, suffix.index);

  if (!PATH_ONLY_CHARACTERS.test(written) || written.startsWith("~")) return undefined;
  const path = checkoutRelativePath(written, repository);

  if (path === undefined) return undefined;
  const name = path.slice(path.lastIndexOf("/") + 1);
  const dot = name.lastIndexOf(".");
  const extension = dot < 0 ? "" : name.slice(dot + 1);

  if (!EXTENSION.test(extension)) return undefined;

  if (!written.includes("/") && !BARE_NAME_EXTENSIONS.has(extension.toLowerCase())) {
    return undefined;
  }

  const line = suffix === null ? undefined : Number(suffix[1]);

  if (line === 0) return undefined;

  return { kind: INLINE_CODE_TARGET.FILE, path, line };
}

export function inlineCodeTarget(
  words: string,
  repository: string | null,
): InlineCodeTarget | undefined {
  if (words.length === 0 || words.length > MAX_CHARS || !PATH_CHARACTERS.test(words)) {
    return undefined;
  }

  return webTarget(words) ?? fileTarget(words, repository);
}
