import { INTEGRATION_PROVIDER } from "@repo/features/integration-wire";
import { PRODUCT_NAME } from "@repo/features/product-name";
import { TASK_STATUS } from "@repo/features/task-wire";
import {
  BUTTON_VARIANT,
  Button,
  createToastManager,
  GAP,
  INLINE_REF_NAME,
  Inline,
  type MarkProvider,
  STATUS_TONE,
  type StandingToast,
  TaskStatusMark,
  TOAST_TYPE,
  Toast,
  ToastActions,
  type ToastChip,
  type ToastCopy,
  ToastStack,
  type ToastStackManager,
  type ToastTone,
} from "@repo/ui";
import { GLYPH } from "@repo/ui/icons";
import { type ReactNode, useEffect, useState } from "react";
import type { Example } from "../example";
import { CatalogSection } from "../section";

function noop(): void {}

interface CatalogNotice {
  readonly id: string;
  readonly tone: ToastTone;
  readonly words: string;
  readonly detail?: string;
  readonly mark?: MarkProvider;
  readonly glyph?: () => React.JSX.Element;
  readonly chip?: ToastChip;
  readonly afterChip?: string;
  readonly action?: { readonly label: string; readonly href?: string };
  readonly copy?: ToastCopy;
}

function CatalogToast({
  toast,
  manager,
}: {
  toast: StandingToast<CatalogNotice>;
  manager: ToastStackManager<CatalogNotice>;
}): ReactNode {
  const notice = toast.data;

  if (notice === undefined) return null;
  const { action, copy } = notice;
  const href = action?.href;

  return (
    <Toast
      toast={toast}
      tone={notice.tone}
      glyph={notice.glyph}
      mark={notice.mark}
      words={notice.words}
      chip={notice.chip}
      afterChip={notice.afterChip}
      detail={notice.detail}
      actions={
        <ToastActions
          {...(action === undefined
            ? {}
            : {
                label: action.label,
                href,
                onPress:
                  href === undefined ? noop : () => window.open(href, "_blank", "noreferrer"),
              })}
          copy={copy}
          dismissLabel="Dismiss"
          onDismiss={() => manager.close(toast.id)}
        />
      }
    />
  );
}

function CatalogStack({
  label,
  shown,
  manager,
  single = false,
}: {
  label: string;
  shown: readonly CatalogNotice[];
  manager: ToastStackManager<CatalogNotice>;
  single?: boolean;
}): React.JSX.Element {
  const [frame, setFrame] = useState<HTMLDivElement | null>(null);
  useEffect(() => {
    if (frame === null) return;

    for (const notice of shown) manager.add({ id: notice.id, ...standing(notice) });
  }, [frame, manager, shown]);

  return (
    <div className="catalog-toast-stage" data-single={single || undefined} ref={setFrame}>
      {frame === null ? null : (
        <ToastStack manager={manager} label={label} container={frame}>
          {(toast) => <CatalogToast key={toast.id} toast={toast} manager={manager} />}
        </ToastStack>
      )}
    </div>
  );
}

function standing(notice: CatalogNotice) {
  return {
    title: notice.words,
    description: notice.detail,
    priority: notice.tone === STATUS_TONE.DANGER ? ("high" as const) : ("low" as const),
    timeout: 0,
    type: notice.tone === STATUS_TONE.WORKING ? TOAST_TYPE.WORKING : undefined,
    data: notice,
  };
}

function useCatalogManager(): ToastStackManager<CatalogNotice> {
  return useState(() => createToastManager<CatalogNotice>())[0];
}

const STACKED: readonly CatalogNotice[] = [
  { id: "copied", tone: STATUS_TONE.COMPLETE, glyph: GLYPH.LINK, words: "Link copied" },
  {
    id: "unsaved",
    tone: STATUS_TONE.DANGER,
    words: "Couldn't save the description",
    detail: "Your change is kept here until you are back online.",
  },
  {
    id: "archived",
    tone: STATUS_TONE.COMPLETE,
    glyph: GLYPH.ARCHIVE,
    words: "Archived",
    chip: { glyph: <GLYPH.AGENT />, label: "Refactor auth middleware", kind: "agent" },
    action: { label: "Undo" },
  },
];

const ACTING: readonly CatalogNotice[] = [
  {
    id: "status",
    tone: STATUS_TONE.COMPLETE,
    glyph: () => <TaskStatusMark status={TASK_STATUS.DONE} />,
    words: "Marked",
    chip: { glyph: <GLYPH.TASK />, label: "Fix the login redirect", kind: "task" },
    afterChip: "done",
    action: { label: "Undo" },
  },
  {
    id: "expired",
    tone: STATUS_TONE.ATTENTION,
    mark: INTEGRATION_PROVIDER.LINEAR,
    words: "Linear's sign-in expired",
    action: { label: "Reconnect" },
  },
  {
    id: "credit",
    tone: STATUS_TONE.DANGER,
    words: "Your OpenAI account is out of credit.",
    action: {
      label: "Add credit",
      href: "https://platform.openai.com/settings/organization/billing/overview",
    },
  },
];

function Toasts(): React.JSX.Element {
  const manager = useCatalogManager();

  return (
    <CatalogSection id="toast-stack" title="Stacked in the corner">
      <CatalogStack label="Notifications" shown={STACKED} manager={manager} />
    </CatalogSection>
  );
}

function Acting(): React.JSX.Element {
  const manager = useCatalogManager();

  return (
    <CatalogSection id="toast-actions" title="Carrying an action">
      <CatalogStack label="Action notifications" shown={ACTING} manager={manager} />
    </CatalogSection>
  );
}

const FAILURE_DETAILS = [
  `${PRODUCT_NAME} error details. Include these when you report this problem:`,
  "time: 2026-10-29T18:20:03.198Z",
  "failure.surface: agent.stop",
  "failure.kind: unexpected",
  "failure.code: TypeError",
].join("\n");

function copyToClipboard(text: string): Promise<void> {
  return navigator.clipboard.writeText(text);
}

const FAILURE_COPY: ToastCopy = { text: FAILURE_DETAILS, what: "details", copy: copyToClipboard };

const FAILED: readonly CatalogNotice[] = [
  {
    id: "unstopped",
    tone: STATUS_TONE.DANGER,
    words: "The agent could not be stopped.",
    copy: FAILURE_COPY,
  },
  {
    id: "unsaved",
    tone: STATUS_TONE.DANGER,
    words: "Your description edits could not be saved.",
    action: { label: "Try again" },
    copy: FAILURE_COPY,
  },
];

function Failures(): React.JSX.Element {
  const manager = useCatalogManager();

  return (
    <CatalogSection id="toast-failure-copy" title="Failures copy their details">
      <CatalogStack label="Failure notifications" shown={FAILED} manager={manager} />
    </CatalogSection>
  );
}

const SAYING = {
  [STATUS_TONE.WORKING]: "Adding to the description…",
  [STATUS_TONE.COMPLETE]: "Added to the description",
  [STATUS_TONE.DANGER]: "The description could not be saved.",
} as const;

type Outcome = keyof typeof SAYING;

const WORK_ID = "work";

const WORK: readonly CatalogNotice[] = [
  { id: WORK_ID, tone: STATUS_TONE.WORKING, words: SAYING[STATUS_TONE.WORKING] },
];

function Working(): React.JSX.Element {
  const manager = useCatalogManager();

  const say = (tone: Outcome) => {
    const notice = { id: WORK_ID, tone, words: SAYING[tone] };
    manager.add({ id: WORK_ID, ...standing(notice) });
  };

  return (
    <CatalogSection id="toast-working" title="Working, then done in place">
      <Inline gap={GAP.CONTROL}>
        <Button variant={BUTTON_VARIANT.OUTLINE} onClick={() => say(STATUS_TONE.WORKING)}>
          Start
        </Button>
        <Button variant={BUTTON_VARIANT.OUTLINE} onClick={() => say(STATUS_TONE.COMPLETE)}>
          Succeed
        </Button>
        <Button variant={BUTTON_VARIANT.OUTLINE} onClick={() => say(STATUS_TONE.DANGER)}>
          Fail
        </Button>
      </Inline>
      <CatalogStack label="Working notifications" shown={WORK} manager={manager} />
    </CatalogSection>
  );
}

function Swiped(): React.JSX.Element {
  const manager = useCatalogManager();
  const [shown] = useState<readonly CatalogNotice[]>(() => [swipeable()]);

  return (
    <CatalogSection id="toast-swipe" title="Swiped away">
      <Button variant={BUTTON_VARIANT.OUTLINE} onClick={() => manager.add(standing(swipeable()))}>
        Show again
      </Button>
      <CatalogStack label="Swipeable notifications" shown={shown} manager={manager} />
    </CatalogSection>
  );
}

function swipeable(): CatalogNotice {
  return {
    id: crypto.randomUUID(),
    tone: STATUS_TONE.COMPLETE,
    glyph: GLYPH.ARCHIVE,
    words: "Agent archived",
    detail: "Swipe it sideways",
    action: { label: "Undo" },
  };
}

const LONG_TASK = "Fix toast alignment with long chips, and audit every toast in the app";

const LONG_AGENT = "Refactor the auth middleware so every route reads the session once";

const LONG_ITEM = "Should the migration keep the old column until every client is released?";

const SPELLED: readonly CatalogNotice[] = [
  {
    id: "marked-long",
    tone: STATUS_TONE.COMPLETE,
    glyph: () => <TaskStatusMark status={TASK_STATUS.DONE} />,
    words: "Marked",
    chip: { glyph: <GLYPH.TASK />, label: LONG_TASK, kind: "task" },
    afterChip: "done",
    action: { label: "Undo" },
  },
  {
    id: "moved-long",
    tone: STATUS_TONE.COMPLETE,
    glyph: () => <TaskStatusMark status={TASK_STATUS.IN_PROGRESS} />,
    words: "Moved",
    chip: { glyph: <GLYPH.TASK />, label: LONG_TASK, kind: "task" },
    afterChip: "to In progress",
    action: { label: "Undo" },
  },
  {
    id: "archived-long",
    tone: STATUS_TONE.COMPLETE,
    glyph: GLYPH.ARCHIVE,
    words: "Archived",
    chip: { glyph: <GLYPH.AGENT />, label: LONG_AGENT, kind: "agent" },
    action: { label: "Undo" },
  },
  {
    id: "undid-long",
    tone: STATUS_TONE.COMPLETE,
    glyph: GLYPH.ARCHIVE,
    words: "Undid: Archived",
    chip: { glyph: <GLYPH.AGENT />, label: LONG_AGENT, kind: "agent" },
  },
  {
    id: "acknowledged-long",
    tone: STATUS_TONE.COMPLETE,
    words: "Acknowledged:",
    chip: { glyph: <GLYPH.INBOX />, label: LONG_ITEM, kind: "Inbox item" },
    action: { label: "Undo" },
  },
  {
    id: "marked-short",
    tone: STATUS_TONE.COMPLETE,
    glyph: () => <TaskStatusMark status={TASK_STATUS.DONE} />,
    words: "Marked",
    chip: { glyph: <GLYPH.TASK />, label: "Fix the login redirect", kind: "task" },
    afterChip: "done",
    action: { label: "Undo" },
  },
  {
    id: "closed-number",
    tone: STATUS_TONE.COMPLETE,
    words: "Closed",
    chip: {
      glyph: <GLYPH.PULL_REQUEST />,
      label: "#13897",
      kind: "pull request",
      name: INLINE_REF_NAME.WHOLE,
    },
    action: { label: "Reopen" },
  },
  {
    id: "marked-tiny",
    tone: STATUS_TONE.COMPLETE,
    glyph: () => <TaskStatusMark status={TASK_STATUS.DONE} />,
    words: "Marked",
    chip: { glyph: <GLYPH.TASK />, label: "Ship", kind: "task" },
    afterChip: "done",
    action: { label: "Undo" },
  },
  {
    id: "wrapped-bare",
    tone: STATUS_TONE.ATTENTION,
    words:
      "The service could not be reached, so your changes are kept on this device until it is back.",
  },
  {
    id: "wrapped-acting",
    tone: STATUS_TONE.DANGER,
    words: "Your OpenAI account is out of credit, so the agents on it are paused.",
    action: { label: "Add credit" },
    copy: FAILURE_COPY,
  },
  {
    id: "detailed-acting",
    tone: STATUS_TONE.COMPLETE,
    glyph: GLYPH.ARCHIVE,
    words: "Agent archived",
    detail: "Its sandbox stops, and its branch and pull requests stay on GitHub.",
    action: { label: "Undo" },
  },
];

function SpelledOne({ notice }: { notice: CatalogNotice }): React.JSX.Element {
  const manager = useCatalogManager();
  const [shown] = useState(() => [notice]);

  return <CatalogStack label={notice.words} shown={shown} manager={manager} single />;
}

function Spelled(): React.JSX.Element {
  return (
    <CatalogSection id="toast-long" title="Long names and wrapping words">
      {SPELLED.map((notice) => (
        <SpelledOne key={notice.id} notice={notice} />
      ))}
    </CatalogSection>
  );
}

function AllToasts(): React.JSX.Element {
  return (
    <>
      <Toasts />
      <Acting />
      <Spelled />
      <Failures />
      <Working />
      <Swiped />
    </>
  );
}

export const TOASTS_EXAMPLE: Example = { id: "toasts", title: "Toasts", Render: AllToasts };
