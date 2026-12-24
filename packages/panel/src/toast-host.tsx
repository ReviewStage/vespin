import { namedPlainLinks, type PlainLinkNames } from "@repo/features/place-chip-model";
import { type StandingToast, Toast, ToastActions, type ToastCopy, ToastStack } from "@repo/ui";
import {
  createContext,
  memo,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useState,
  useSyncExternalStore,
} from "react";
import { copyThroughShell } from "./copy-feedback.js";
import { usePlainLinkNames } from "./tasks/use-link-standing.js";
import {
  forgetToasts,
  type KeptNotice,
  restoreToasts,
  type ToastData,
  toastManager,
} from "./toast.js";

const DETAILS_WHAT = "details";

const DISMISS_LABEL = "Dismiss";

const STACK_LABEL = "Notifications";

const CLEAR_LABEL = "Clear all";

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
      replayMasked={notice.replayMasked}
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
    restoreToasts();

    return forgetToasts;
  }, []);

  return (
    <ToastLinksContext value={links}>
      <ToastLinkNames links={links} />
      <ToastStack manager={toastManager} label={STACK_LABEL} clearLabel={CLEAR_LABEL}>
        {(toast) => <ToastCard key={toast.id} toast={toast} />}
      </ToastStack>
    </ToastLinksContext>
  );
}
