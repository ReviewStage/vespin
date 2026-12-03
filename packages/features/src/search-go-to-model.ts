export const GO_TO = {
  AUTOMATIONS: "automations",
  SETTINGS: "settings",
} as const;

export type GoTo = (typeof GO_TO)[keyof typeof GO_TO];

export const GO_TO_TITLE = {
  [GO_TO.AUTOMATIONS]: "Automations",
  [GO_TO.SETTINGS]: "Settings",
} as const satisfies Record<GoTo, string>;

export const GO_TO_WORDS = {
  TITLE: "Go to",
  COMMANDS: "Commands",
  START: "Start a task",
  MANAGERS: "Managers",
} as const;

export function goToCommandLabel(place: GoTo): string {
  return `${GO_TO_WORDS.TITLE} ${GO_TO_TITLE[place].toLowerCase()}`;
}

export function goToShown(reached: readonly GoTo[], typed: string): readonly GoTo[] {
  const words = typed.trim().toLowerCase();

  if (words === "") return reached;

  return reached.filter((place) => goToCommandLabel(place).toLowerCase().includes(words));
}

export function startTaskLabel(typed: string): string | undefined {
  const words = typed.trim();

  return words === "" ? undefined : `${GO_TO_WORDS.START}: “${words}”`;
}
