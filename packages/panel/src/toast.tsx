import { namedPlainLinks, type PlainLinkNames } from "@repo/features/place-chip-model";
import {
  createToastManager,
  type MarkProvider,
  STATUS_TONE,
  type StandingToast,
  TOAST_TYPE,
  Toast,
  ToastActions,
  type ToastChip,
  type ToastCopy,
  ToastStack,
  type ToastTone,
} from "@repo/ui";
import {
  createContext,
  memo,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { copyThroughShell } from "./copy-feedback.js";
import { failureOfConnection, reportShownFailure, type ShownFailure } from "./failure-report.js";
import { usePlainLinkNames } from "./tasks/use-link-standing.js";

const DETAILS_WHAT = "details";

interface ToastAction {
  readonly label: string;
  readonly href?: string | undefined;
  readonly onPress: () => void;
  readonly replayUnmasked?: boolean | undefined;
}

type ToastSaying =
  | { readonly tone: Exclude<ToastTone, typeof STATUS_TONE.DANGER>; readonly failure?: never }
  | { readonly tone: typeof STATUS_TONE.DANGER; readonly failure: ShownFailure };

export type ToastNotice = {
  readonly words: string;
  readonly glyph?: (() => React.JSX.Element) | undefined;
  readonly mark?: MarkProvider;
  readonly chip?: ToastChip | undefined;
  readonly afterChip?: string | undefined;
  readonly detail?: string;
  readonly subject?: string;
  readonly replayUnmasked?: boolean | undefined;
  readonly onDismiss?: () => void;
  readonly onGone?: () => void;
} & ToastSaying &
  (
    | { readonly action?: ToastAction; readonly persists?: never }
    | { readonly action: ToastAction; readonly persists: true }
    | { readonly subject: string; readonly persists: true; readonly action?: never }
    | {
        readonly tone: typeof STATUS_TONE.WORKING;
        readonly action?: never;
        readonly persists?: never;
      }
  );

type KeptNotice = ToastNotice & { readonly details?: string | undefined };

interface ToastData {
  readonly notice: KeptNotice;
}

interface Kept {
  readonly notice: KeptNotice;
  readonly leaving: boolean;
}

const DISMISS_LABEL = "Dismiss";

const STACK_LABEL = "Notifications";

const toastManager = createToastManager<ToastData>();

const kept = new Map<string, Kept>();

const closingByHost = new Set<string>();

function standsOn(notice: ToastNotice): boolean {
  return notice.persists === true || notice.tone === STATUS_TONE.WORKING;
}

function closed(id: string, notice: KeptNotice): void {
  const byHost = closingByHost.delete(id);

  if (kept.get(id)?.notice === notice) kept.set(id, { notice, leaving: true });

  if (!byHost && notice.persists === true) notice.onDismiss?.();
}

function removed(id: string, notice: KeptNotice): void {
  if (kept.get(id)?.notice !== notice) return;
  kept.delete(id);
  notice.onGone?.();
}

function spokenWords(notice: KeptNotice): string {
  return [notice.words, notice.chip?.label, notice.afterChip]
    .filter((part) => part !== undefined)
    .join(" ");
}

function toastOptions(id: string, notice: KeptNotice) {
  return {
    title: spokenWords(notice),
    description: notice.detail,
    priority: notice.tone === STATUS_TONE.DANGER ? ("high" as const) : ("low" as const),
    timeout: standsOn(notice) ? 0 : undefined,
    type: notice.tone === STATUS_TONE.WORKING ? TOAST_TYPE.WORKING : undefined,
    data: { notice },
    onClose: () => closed(id, notice),
    onRemove: () => removed(id, notice),
  };
}

function replace(id: string, notice: KeptNotice): void {
  const was = kept.get(id);
  kept.set(id, { notice, leaving: false });

  if (was !== undefined && was.notice !== notice) was.notice.onGone?.();
}

function closeByHost(id: string): void {
  const standing = kept.get(id);

  if (standing === undefined || standing.leaving) return;
  closingByHost.add(id);
  toastManager.close(id);
}

function reportSaid(notice: ToastNotice): KeptNotice | undefined {
  if (notice.tone !== STATUS_TONE.DANGER) return notice;
  const details = reportShownFailure(notice.failure, Date.now());

  if (notice.action === undefined && failureOfConnection(notice.failure)) return undefined;

  return { ...notice, details };
}

export function forgetToasts(): void {
  const forgotten = [...kept.values()];

  for (const id of kept.keys()) closingByHost.add(id);
  toastManager.close();
  closingByHost.clear();
  kept.clear();

  for (const { notice } of forgotten) notice.onGone?.();
}

export function useToastsOwner(account: string | undefined): void {
  const last = useRef(account);
  useEffect(() => {
    if (last.current === account) return;
    last.current = account;
    forgetToasts();
  }, [account]);
}

export function showToast(notice: ToastNotice): void {
  const said = reportSaid(notice);

  if (said === undefined) return;
  const id = said.subject ?? crypto.randomUUID();
  replace(id, said);
  toastManager.add({ id, ...toastOptions(id, said) });
}

export function useToast(): (notice: ToastNotice) => void {
  return showToast;
}

export function useWorkingToast(): (words: string) => (notice: ToastNotice) => void {
  return showWorkingToast;
}

function settleWork(subject: string, notice: ToastNotice): void {
  const said = reportSaid(notice);

  if (said === undefined) {
    closeByHost(subject);

    return;
  }

  const standing = kept.get(subject);

  if (standing === undefined || standing.leaving) {
    showToast(said);

    return;
  }

  replace(subject, said);
  toastManager.update(subject, toastOptions(subject, said));
}

function showWorkingToast(words: string): (notice: ToastNotice) => void {
  const subject = crypto.randomUUID();
  showToast({ words, tone: STATUS_TONE.WORKING, subject });

  return (notice: ToastNotice) => settleWork(subject, { ...notice, subject });
}

export function useWithdrawToast(): (subject: string) => void {
  return withdrawToast;
}

export function withdrawToast(subject: string): void {
  closeByHost(subject);
}

function noticeActions(notice: KeptNotice, toastId: string): React.JSX.Element {
  const { action, details } = notice;

  const copy: ToastCopy | undefined =
    details === undefined
      ? undefined
      : { text: details, what: DETAILS_WHAT, copy: copyThroughShell };

  return (
    <ToastActions
      {...(action === undefined
        ? {}
        : { label: action.label, href: action.href, onPress: action.onPress })}
      copy={copy}
      dismissLabel={DISMISS_LABEL}
      onDismiss={() => toastManager.close(toastId)}
      replayUnmasked={action?.replayUnmasked}
    />
  );
}

interface ToastLinks {
  readonly now: () => PlainLinkNames | undefined;
  readonly hold: (links: PlainLinkNames) => void;
  readonly tell: () => void;
  readonly subscribe: (heard: () => void) => () => void;
}

function toastLinks(): ToastLinks {
  let held: PlainLinkNames | undefined;
  const readers = new Set<() => void>();

  return {
    now: () => held,
    hold: (links) => {
      held = links;
    },
    tell: () => {
      for (const reader of readers) reader();
    },
    subscribe: (heard) => {
      readers.add(heard);

      return () => readers.delete(heard);
    },
  };
}

const ToastLinksContext = createContext<ToastLinks | undefined>(undefined);

function ToastLinkNames({ links }: { links: ToastLinks }): null {
  const names = usePlainLinkNames();
  links.hold(names);
  useLayoutEffect(() => links.tell(), [links, names]);

  return null;
}

function useChipLabel(label: string | undefined): string | undefined {
  const links = useContext(ToastLinksContext);

  const named = () => {
    const names = links?.now();

    return label === undefined || names === undefined ? label : namedPlainLinks(label, names);
  };

  return useSyncExternalStore(links?.subscribe ?? NO_SUBSCRIPTION, named, named);
}

function NO_SUBSCRIPTION(): () => void {
  return () => undefined;
}

function NoticeToast({
  toast,
  notice,
}: {
  toast: StandingToast<ToastData>;
  notice: KeptNotice;
}): React.JSX.Element {
  const label = useChipLabel(notice.chip?.label);

  const chip = useMemo(
    () =>
      notice.chip === undefined || label === undefined ? undefined : { ...notice.chip, label },
    [notice.chip, label],
  );

  const actions = useMemo(() => noticeActions(notice, toast.id), [notice, toast.id]);

  return (
    <Toast
      toast={toast}
      tone={notice.tone}
      glyph={notice.glyph}
      mark={notice.mark}
      words={notice.words}
      chip={chip}
      afterChip={notice.afterChip}
      detail={notice.detail}
      replayUnmasked={notice.replayUnmasked}
      actions={actions}
    />
  );
}

const ToastCard = memo(function ToastCard({
  toast,
}: {
  toast: StandingToast<ToastData>;
}): React.JSX.Element | null {
  const notice = toast.data?.notice;

  if (notice === undefined) return null;

  return <NoticeToast toast={toast} notice={notice} />;
});

export function ToastHost(): React.JSX.Element {
  const [links] = useState(toastLinks);

  useEffect(() => {
    for (const [id, standing] of kept) {
      if (!standing.leaving) toastManager.add({ id, ...toastOptions(id, standing.notice) });
    }

    return forgetToasts;
  }, []);

  return (
    <ToastLinksContext value={links}>
      <ToastLinkNames links={links} />
      <ToastStack manager={toastManager} label={STACK_LABEL}>
        {(toast) => <ToastCard key={toast.id} toast={toast} />}
      </ToastStack>
    </ToastLinksContext>
  );
}
