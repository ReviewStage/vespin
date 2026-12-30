import { type InboxLineKind, NEEDS_YOU } from "@repo/features/inbox-list-model";
import { REMIND_WORDS } from "@repo/features/inbox-remind-times";
import type { ManagerFace } from "@repo/features/manager-face";
import type { ModelProvider } from "@repo/features/models-wire";
import type { MatchRange } from "@repo/features/search-tokens";
import { TASK_STATUS_WORDS } from "@repo/features/task-standing-words";
import type { TaskStatus } from "@repo/features/task-wire";
import { dueText, sinceHeard } from "@repo/features/time-format";
import type { Glyph } from "./glyph.js";
import { INBOX_LINE_LOOK } from "./inbox-line-model.js";
import type { Face } from "./marks.js";
import type { RowActs, RowHeard } from "./row-look.js";
import { type BrandColors, STATUS_TONE } from "./tokens/colors.js";

export const UNREAD_WORDS = "Unread";

export type RowHolder = { readonly name: string } & (
  | {
      readonly status?: TaskStatus | undefined;
      readonly manager?: undefined;
      readonly writer?: undefined;
    }
  | {
      readonly status?: undefined;
      readonly manager: { readonly face: ManagerFace; readonly working: boolean };
      readonly writer?: undefined;
    }
  | {
      readonly status?: undefined;
      readonly manager?: undefined;
      readonly writer: Face & {
        readonly agent: boolean;
        readonly harness?: ModelProvider | undefined;
      };
    }
);

export type RowLead =
  | {
      readonly agent: {
        readonly face?: ManagerFace | undefined;
        readonly harness?: ModelProvider | undefined;
      };
      readonly status?: undefined;
      readonly person?: undefined;
    }
  | { readonly agent?: undefined; readonly status: TaskStatus; readonly person?: undefined }
  | { readonly agent?: undefined; readonly status?: undefined; readonly person: Face };

export const THREAD_ROW_LOOK = {
  INBOX: "inbox",
  PLACE: "place",
} as const;

type ThreadRowLook = (typeof THREAD_ROW_LOOK)[keyof typeof THREAD_ROW_LOOK];

export type ListRowProps = RowActs & {
  readonly id: string;
  readonly title: string;
  readonly look?: ThreadRowLook | undefined;
  readonly task?: RowHolder | undefined;
  readonly line?: InboxLineKind | undefined;
  readonly summary?: string | undefined;
  readonly summaryMarks?: readonly MatchRange[] | undefined;
  readonly summaryWraps?: boolean | undefined;
  readonly glyph?: Glyph | undefined;
  readonly lead?: RowLead | undefined;
  readonly detail?: string | undefined;
  readonly unread?: boolean | undefined;
  readonly done?: boolean | undefined;
  readonly face?: Face | undefined;
  readonly at?: number | undefined;
  readonly due?: number | undefined;
};

export function titleInk(colors: BrandColors, unread: boolean, done: boolean): string {
  if (done) return colors.TEXT_MUTED;

  return unread ? colors.TEXT : colors.TEXT_BODY;
}

export function threadHeard(props: ListRowProps, moment: number): RowHeard {
  const { title, task, line, summary, unread = false, face, at, due } = props;
  const asks = line !== undefined && INBOX_LINE_LOOK[line]?.tone === STATUS_TONE.ATTENTION;

  return {
    label: title,
    value: [
      unread && UNREAD_WORDS,
      asks && NEEDS_YOU.LABEL,
      props.detail,
      summary?.trim(),
      task?.name,
      task?.status === undefined ? undefined : TASK_STATUS_WORDS[task.status],
      props.lead?.status === undefined ? undefined : TASK_STATUS_WORDS[props.lead.status],
      face?.name,
      due !== undefined
        ? `${REMIND_WORDS.DUE} ${dueText(due, moment)}`
        : at === undefined
          ? undefined
          : sinceHeard(at, moment),
    ],
  };
}
