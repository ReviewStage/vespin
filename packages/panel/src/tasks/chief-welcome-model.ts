import { MANAGER_CHAT_AUTHOR, type ManagerChatAuthor } from "@repo/features/manager-chat-live";
import { SETUP_WORDS } from "@repo/settings";

export const CHIEF_START = {
  SETUP_TITLE: "Get set up",
  ASKS_TITLE: "Try one of these",
  MANAGERS: "Create your managers",
  ENVIRONMENT: "Set up your cloud environment",
  AGENT: SETUP_WORDS.AGENT,
  GITHUB: "Connect GitHub",
  FIRST_TASK: "Ask for your first task",
  FIRST_TASK_DONE: "Sent. Your Chief of Staff takes it from here.",
} as const;

export const CHIEF_START_SHOWN = {
  NONE: "none",
  HIRE: "hire",
  CHECKLIST: "checklist",
  ASKS: "asks",
} as const;

export type ChiefStartShown = (typeof CHIEF_START_SHOWN)[keyof typeof CHIEF_START_SHOWN];

export interface ChiefSetupState {
  readonly managersLeft: boolean | undefined;
  readonly environmentLeft: boolean | undefined;
  readonly agentLeft: boolean | undefined;
  readonly repositoryLeft: boolean | undefined;
  readonly written: boolean;
  readonly empty: boolean;
}

export function chiefStartShown({ written, empty, ...left }: ChiefSetupState): ChiefStartShown {
  if (left.managersLeft === true && empty) return CHIEF_START_SHOWN.HIRE;

  const steps = Object.values(left);

  if (steps.includes(true)) return CHIEF_START_SHOWN.CHECKLIST;

  if (written || steps.includes(undefined)) return CHIEF_START_SHOWN.NONE;

  return CHIEF_START_SHOWN.ASKS;
}

export function chiefChatFresh(
  messages: readonly { readonly message: { readonly authorKind: ManagerChatAuthor } }[],
  pending: number,
  threads: number | undefined,
): boolean {
  return (
    pending === 0 &&
    threads === 0 &&
    messages.every((line) => line.message.authorKind !== MANAGER_CHAT_AUTHOR.PERSON)
  );
}

export const CHIEF_ASK_KIND = {
  MANAGERS: "managers",
  ENVIRONMENT: "environment",
  ISSUES: "issues",
  PULL_REQUESTS: "pull-requests",
  RED_MAIN: "red-main",
  DIGEST: "digest",
} as const;

type ChiefAskKind = (typeof CHIEF_ASK_KIND)[keyof typeof CHIEF_ASK_KIND];

export interface ChiefAsk {
  readonly kind: ChiefAskKind;
  readonly lead: string;
  readonly repository: string | undefined;
  readonly rest: string;
  readonly what: string;
  readonly words: string;
}

function ask(
  kind: ChiefAskKind,
  lead: string,
  repository: string | undefined,
  rest: string,
  what: string,
): ChiefAsk {
  return {
    kind,
    lead,
    repository,
    rest,
    what,
    words: `${lead}${repository ?? ""}${rest}`,
  };
}

export function chiefAsks(repositories: readonly string[]): readonly ChiefAsk[] {
  const [first, second = first] = repositories;

  return [
    ...(first === undefined
      ? []
      : [
          ask(
            CHIEF_ASK_KIND.ISSUES,
            "Split ",
            first,
            "'s open issues into tasks and start agents on the top 3.",
            "Each task gets its own agent, branch and pull request.",
          ),
        ]),
    ask(
      CHIEF_ASK_KIND.PULL_REQUESTS,
      "Review my open pull requests and tell me which need me.",
      undefined,
      "",
      "Agents read each diff and its checks; only your calls reach your Inbox.",
    ),
    ...(second === undefined
      ? []
      : [
          ask(
            CHIEF_ASK_KIND.RED_MAIN,
            "When ",
            second,
            "'s main goes red, start an agent to fix it.",
            "An automation that opens a fix and tells you when it's ready.",
          ),
        ]),
    ask(
      CHIEF_ASK_KIND.DIGEST,
      "Every weekday at 9, tell me what my agents finished.",
      undefined,
      "",
      "An automation that posts a digest to your Inbox.",
    ),
  ];
}

export const MANAGERS_ASK: ChiefAsk = ask(
  CHIEF_ASK_KIND.MANAGERS,
  "Look through my repositories and suggest the managers I need.",
  undefined,
  "",
  "",
);

export function environmentAsk(repositories: readonly string[]): ChiefAsk {
  const [first] = repositories;

  return ask(
    CHIEF_ASK_KIND.ENVIRONMENT,
    "Set up ",
    first,
    first === undefined
      ? "my repositories so cloud agents start ready to work."
      : " so cloud agents start ready to work.",
    "",
  );
}

export function firstTaskAsk(repositories: readonly string[]): ChiefAsk {
  const [first] = repositories;

  return first === undefined
    ? ask(
        CHIEF_ASK_KIND.ISSUES,
        "Find one bug worth fixing in my code and fix it.",
        undefined,
        "",
        "",
      )
    : ask(
        CHIEF_ASK_KIND.ISSUES,
        "Find one bug worth fixing in ",
        first,
        " and open a pull request for it.",
        "",
      );
}
