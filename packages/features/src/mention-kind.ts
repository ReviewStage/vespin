export const MENTION_FROM = {
  FILES: "files",
  DESCRIPTION: "description",
  TASKS: "tasks",
  PAGES: "pages",
  MANAGERS: "managers",
  AGENTS: "agents",
  PEOPLE: "people",
  THREADS: "threads",
  AUTOMATIONS: "automations",
  PULL_REQUESTS: "prs",
  SKILLS: "skills",
  DATES: "dates",
  APPS: "apps",
  MACHINES: "machines",
  SERVERS: "servers",
  SERVER: "server",
} as const;

type MentionFrom = (typeof MENTION_FROM)[keyof typeof MENTION_FROM];

export const MENTION_BROWSE = "Browse";

export const MENTION_WIDEN = "All kinds";

const MENTION_FROM_ALIAS: ReadonlyMap<string, MentionFrom> = new Map([
  ["plan", MENTION_FROM.DESCRIPTION],
]);

export interface TypedMentionKind {
  readonly word: string;
  readonly entry: string;
}

export function typedMentionKind(query: string): TypedMentionKind | undefined {
  const typed = /^([^\s:]+):/u.exec(query);
  const typedWord = typed?.[1]?.toLowerCase();

  if (typed === null || typedWord === undefined) return undefined;

  return { word: MENTION_FROM_ALIAS.get(typedWord) ?? typedWord, entry: typed[0] };
}

export function narrowingQuery(word: string, term: string): string {
  return `${word}:${term}`;
}
