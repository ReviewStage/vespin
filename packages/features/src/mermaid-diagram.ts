import { cutText } from "@repo/wire";

export const DIAGRAM_LANGUAGE = "mermaid";

export const DIAGRAM_WORDS = {
  HEAD: "Diagram",
  SHOW_CODE: "Show code",
  SHOW_DIAGRAM: "Show diagram",
} as const;

const ALT_LIMIT = 80;

const FRONT_MATTER = /^\s*---[ \t]*\n([\s\S]*?)\n---[ \t]*(?:\n|$)/u;

const FRONT_TITLE = /^title:(.*)$/mu;

const BODY_TITLE = /^[ \t]*(?:\w+[ \t]+)?title[ \t](.*)$/mu;

const COMMENT = "%%";

export const DIAGRAM_ROLE = {
  GROUND: "ground",
  WORDS: "words",
  LINES: "lines",
  BOX: "box",
  RAISED: "raised",
  EDGE: "edge",
  GROUP: "group",
  GROUP_EDGE: "groupEdge",
} as const;

export type DiagramRole = (typeof DIAGRAM_ROLE)[keyof typeof DIAGRAM_ROLE];

const MERMAID_ROLE = {
  primaryColor: DIAGRAM_ROLE.BOX,
  primaryBorderColor: DIAGRAM_ROLE.EDGE,
  primaryTextColor: DIAGRAM_ROLE.WORDS,
  secondaryColor: DIAGRAM_ROLE.RAISED,
  tertiaryColor: DIAGRAM_ROLE.RAISED,
  lineColor: DIAGRAM_ROLE.LINES,
  textColor: DIAGRAM_ROLE.WORDS,
  actorBkg: DIAGRAM_ROLE.BOX,
  actorBorder: DIAGRAM_ROLE.EDGE,
  actorTextColor: DIAGRAM_ROLE.WORDS,
  signalColor: DIAGRAM_ROLE.LINES,
  signalTextColor: DIAGRAM_ROLE.WORDS,
  noteBkgColor: DIAGRAM_ROLE.RAISED,
  noteBorderColor: DIAGRAM_ROLE.EDGE,
  noteTextColor: DIAGRAM_ROLE.WORDS,
  edgeLabelBackground: DIAGRAM_ROLE.RAISED,
  clusterBkg: DIAGRAM_ROLE.GROUP,
  clusterBorder: DIAGRAM_ROLE.GROUP_EDGE,
} as const satisfies Record<string, DiagramRole>;

export type DiagramThemeVariables = { readonly darkMode: boolean } & Partial<
  Record<keyof typeof MERMAID_ROLE, string>
>;

function titleWords(match: RegExpExecArray | null): string | undefined {
  const words = match?.[1]?.trim();

  return words === undefined || words === "" ? undefined : words;
}

function silentLine(line: string): boolean {
  const words = line.trim();

  return words === "" || words.startsWith(COMMENT);
}

function altWords(line: string): string {
  const words = line.replace(/^["']|["']$/gu, "").trim();

  return cutText(words, ALT_LIMIT, { trimEnd: true });
}

export function diagramAlt(code: string): string {
  const front = FRONT_MATTER.exec(code);
  const body = front === null ? code : code.slice(front[0].length);
  const title = titleWords(FRONT_TITLE.exec(front?.[1] ?? "")) ?? titleWords(BODY_TITLE.exec(body));
  const first = body.split("\n").find((line) => !silentLine(line));
  const words = altWords(title ?? first ?? "");

  return words === "" ? DIAGRAM_WORDS.HEAD : `${DIAGRAM_WORDS.HEAD}: ${words}`;
}

export function diagramThemeVariablesOf(
  colorOf: (role: DiagramRole) => string | undefined,
  dark: boolean,
): DiagramThemeVariables {
  const colors = Object.entries(MERMAID_ROLE).flatMap(([name, role]) => {
    const color = colorOf(role);

    return color === undefined ? [] : [[name, color]];
  });

  return { ...Object.fromEntries(colors), darkMode: dark };
}
