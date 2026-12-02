export const SHORTCUT_FLAG_GUARD_RULE = "vespin/no-shortcut-flag";

export const SUBJECT_ARGUMENT: ReadonlyMap<string, number> = new Map([
  ["commandAction", 2],
  ["markReadItem", 1],
  ["versionHistoryItem", 1],
  ["keyedStatusSubmenu", 3],
  ["remindEntries", 2],
  ["resolveAction", 2],
  ["pinAction", 2],
]);

export function callsSubjectBuilder(text: string): boolean {
  return [...SUBJECT_ARGUMENT.keys()].some((name) =>
    new RegExp(`\\b${name}\\s*\\(`, "u").test(text),
  );
}
