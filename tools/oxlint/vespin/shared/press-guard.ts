import { matchesGlob } from "node:path";

import { Schema } from "effect";

import { repositoryPathOf, UI_PACKAGE } from "./repository-path.ts";

export const RAW_CONTROL_ELEMENTS: ReadonlySet<string> = new Set([
  "button",
  "input",
  "select",
  "textarea",
  "summary",
]);

export const HIDDEN_INPUT = { ELEMENT: "input", TYPE: "hidden" } as const;

export const PRESSABLE_ROLES: ReadonlySet<string> = new Set([
  "button",
  "checkbox",
  "link",
  "menuitem",
  "menuitemcheckbox",
  "menuitemradio",
  "option",
  "radio",
  "slider",
  "switch",
  "tab",
]);

export const LINK_ROLE = "link";
export const ANCHOR_ELEMENT = "a";

const PRESS_EVENT_NAMES = [
  "onClick",
  "onDoubleClick",
  "onAuxClick",
  "onContextMenu",
  "onMouseDown",
  "onMouseUp",
  "onPointerDown",
  "onPointerUp",
  "onTouchStart",
  "onTouchEnd",
];

const KEY_EVENT_NAMES = ["onKeyDown", "onKeyUp"];

function withCaptureForms(names: readonly string[]): ReadonlySet<string> {
  return new Set(names.flatMap((name) => [name, `${name}Capture`]));
}

export const PRESS_EVENTS = withCaptureForms(PRESS_EVENT_NAMES);

export const KEY_EVENTS = withCaptureForms(KEY_EVENT_NAMES);

export const FOCUS_ATTRIBUTES: ReadonlySet<string> = new Set(["tabIndex", "contentEditable"]);

export function isOutsideUi(filename: string): boolean {
  return !repositoryPathOf(filename).startsWith(UI_PACKAGE);
}

const DISABLE_DIRECTIVES = [
  /\/\/\s*(?:eslint|oxlint)-disable(?:-next-line|-line)?(?![\w-])([^\n]*)/gu,
  /\/\*\s*(?:eslint|oxlint)-disable(?:-next-line|-line)?(?![\w-])([\s\S]*?)\*\//gu,
];

export function suppressionLines(
  text: string,
  isGuarded: (rule: string) => boolean,
): readonly number[] {
  const lines: number[] = [];
  for (const directive of DISABLE_DIRECTIVES) {
    for (const match of text.matchAll(directive)) {
      const named = (match[1] ?? "").split("--")[0] ?? "";
      const rules = named.split(/[\s,]+/u).filter((rule) => rule.length > 0);
      if (rules.length > 0 && !rules.some(isGuarded)) continue;
      lines.push(text.slice(0, match.index).split("\n").length);
    }
  }
  return lines.sort((left, right) => left - right);
}

export const JSX_SOURCE = /\.(?:tsx|jsx|js|mjs|cjs)$/u;

const PLUGIN_PREFIX = "vespin/";

const TEST_EXCEPTIONS: ReadonlySet<string> = new Set(["vespin/enforce-delete-with-where"]);

const TEST_GLOB = /^\*\*\/\*\.test\.[cm]?[jt]sx?$/u;

export function isPluginRule(rule: string): boolean {
  return rule.startsWith(PLUGIN_PREFIX);
}

const LintConfigSchema = Schema.Struct({
  rules: Schema.Record(Schema.String, Schema.Unknown),
  overrides: Schema.optionalKey(
    Schema.Array(
      Schema.Struct({
        files: Schema.Array(Schema.String),
        rules: Schema.optionalKey(Schema.Record(Schema.String, Schema.Unknown)),
      }),
    ),
  ),
});

export function configProblems(config: unknown, ruleNames: readonly string[]): readonly string[] {
  const { rules, overrides = [] } = Schema.decodeUnknownSync(LintConfigSchema)(config);
  const unset = ruleNames
    .map((name) => `${PLUGIN_PREFIX}${name}`)
    .filter((rule) => rules[rule] !== "error")
    .map((rule) => `"rules" must set "${rule}" to "error"`);
  const overridden = overrides.flatMap((override) => {
    const testsOnly = override.files.every((glob) => TEST_GLOB.test(glob));
    return Object.keys(override.rules ?? {})
      .filter((rule) => isPluginRule(rule) && !(testsOnly && TEST_EXCEPTIONS.has(rule)))
      .map((rule) => `no override may name "${rule}"`);
  });
  return [...unset, ...overridden];
}

function patternHides(pattern: string, file: string): boolean {
  const trimmed = pattern.replace(/^\//u, "").replace(/\/$/u, "");
  const anchored = pattern.replace(/\/$/u, "").includes("/");
  const glob = undotted(anchored ? trimmed : `**/${trimmed}`);
  const path = undotted(file);
  return matchesGlob(path, glob) || matchesGlob(path, `${glob}/**`);
}

function undotted(text: string): string {
  return text.replace(/(^|\/)\./gu, "$1\u0001.");
}

export function ignoredFiles(
  config: unknown,
  files: readonly string[],
): ReadonlyMap<string, readonly string[]> {
  const hidden = new Map<string, string[]>();
  const patterns: unknown =
    config !== null && typeof config === "object" ? Reflect.get(config, "ignorePatterns") : [];
  if (!Array.isArray(patterns)) return hidden;
  const entries = patterns.filter((pattern): pattern is string => typeof pattern === "string");
  for (const file of files) {
    const deciding = entries.findLast((entry) => patternHides(entry.replace(/^!/u, ""), file));
    if (deciding === undefined || deciding.startsWith("!")) continue;
    hidden.set(deciding, [...(hidden.get(deciding) ?? []), file]);
  }
  return hidden;
}
