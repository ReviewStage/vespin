import { iosTabOfGroup } from "@repo/features/ios-app-links";
import { WINDOW_SIZE_CLASS, windowSizeClass } from "@repo/ui-native";
import {
  closePanelThread,
  collapseThreadPanel,
  expandThreadPanel,
  openPanelThread,
  type PanelThread,
  type StandingPage,
  type ThreadPageRoute,
  type ThreadPanelState,
  threadPanelStart,
} from "@repo/ui-native/thread-panel-model";
import { useIsFocused, usePathname, useRouter, useSegments } from "expo-router";
import {
  createContext,
  type ReactNode,
  type RefObject,
  use,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Dimensions } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { ManagerThread } from "./screens/manager-thread-screens.js";
import { APP_SIDEBAR } from "./sidebar-shown.js";
import { OwnTabContext, tabGroupOf, useOnOwnTab, useOwnTab } from "./tab-route.js";

const THREAD_ROUTE = "/tasks/agent/[id]/thread/[root]";

const NO_PAGE: StandingPage = { pathname: "", tab: undefined };

type ThreadPanel = {
  readonly open: PanelThread | undefined;
  readonly show: (thread: PanelThread) => void;
  readonly close: () => void;
};

const ThreadPanelContext = createContext<ThreadPanel | undefined>(undefined);

type InspectorProps = {
  readonly showInspector: boolean;
  readonly onInspectorHide: () => void;
  readonly onCollapse: () => void;
  readonly onExpand: () => void;
};

const InspectorPropsContext = createContext<InspectorProps | undefined>(undefined);

function collapsedAtStart(): boolean {
  const { width, height } = Dimensions.get("window");

  return windowSizeClass(width, height) === WINDOW_SIZE_CLASS.COMPACT;
}

function StandingPageKeeper({ into }: { readonly into: RefObject<StandingPage> }) {
  const pathname = usePathname();
  const tab = iosTabOfGroup(tabGroupOf(useSegments()));

  useEffect(() => {
    into.current = { pathname, tab };
  }, [into, pathname, tab]);

  return null;
}

export function ThreadPanelProvider({ children }: { readonly children: ReactNode }) {
  const router = useRouter();
  const [state, setState] = useState(() => threadPanelStart(collapsedAtStart()));
  const now = useRef(state);
  const standing = useRef(NO_PAGE);

  const step = useCallback(
    (next: ThreadPanelState, push: ThreadPageRoute | undefined) => {
      now.current = next;
      setState(next);

      if (push !== undefined) router.push({ pathname: push.pathname, params: { ...push.params } });
    },
    [router],
  );

  const show = useCallback(
    (thread: PanelThread) => {
      const next = openPanelThread(now.current, thread);
      step(next.state, next.push);
    },
    [step],
  );

  const close = useCallback(() => step(closePanelThread(now.current), undefined), [step]);

  const onCollapse = useCallback(() => {
    const next = collapseThreadPanel(now.current);
    step(next.state, next.push);
  }, [step]);

  const onExpand = useCallback(() => {
    const next = expandThreadPanel(now.current, standing.current);

    if (next.pop) router.back();
    step(next.state, undefined);
  }, [router, step]);

  const panel = useMemo(() => ({ open: state.open, show, close }), [state.open, show, close]);

  const inspector = useMemo(
    () => ({
      showInspector: !state.collapsed && state.open !== undefined,
      onInspectorHide: close,
      onCollapse,
      onExpand,
    }),
    [state, close, onCollapse, onExpand],
  );

  return (
    <ThreadPanelContext value={panel}>
      <InspectorPropsContext value={inspector}>
        <StandingPageKeeper into={standing} />
        {children}
      </InspectorPropsContext>
    </ThreadPanelContext>
  );
}

export function useInspectorProps(): InspectorProps | undefined {
  return use(InspectorPropsContext);
}

export function ThreadPanel() {
  const open = use(ThreadPanelContext)?.open;

  if (open === undefined) return null;

  return (
    <SafeAreaProvider>
      <OwnTabContext value={open.tab}>
        <ManagerThread key={open.root} id={open.agentId} root={open.root} />
      </OwnTabContext>
    </SafeAreaProvider>
  );
}

export function useInspectorThread(agentId: string): string | undefined {
  const open = use(ThreadPanelContext)?.open;

  return open?.agentId === agentId ? open.root : undefined;
}

export function useOpenChatThread(agentId: string): (root: string) => void {
  const panel = use(ThreadPanelContext);
  const router = useRouter();
  const onOwnTab = useOnOwnTab();
  const tab = useOwnTab();

  return useCallback(
    (root: string) => {
      if (APP_SIDEBAR && panel !== undefined) {
        panel.show({ agentId, root, tab });

        return;
      }

      router.push({ pathname: onOwnTab(THREAD_ROUTE), params: { id: agentId, root } });
    },
    [panel, router, onOwnTab, tab, agentId],
  );
}

export function useChatThreadPanel(agentId: string): void {
  const panel = use(ThreadPanelContext);
  const focused = useIsFocused();
  const open = panel?.open?.agentId === agentId;
  const close = panel?.close ?? noClose;
  const wasFocused = useRef(focused);
  const openNow = useRef(open);

  useEffect(() => {
    openNow.current = open;
  }, [open]);

  useEffect(() => {
    const lost = wasFocused.current && !focused;
    wasFocused.current = focused;

    if (lost && openNow.current) close();
  }, [focused, close]);

  useEffect(
    () => () => {
      if (openNow.current) close();
    },
    [close],
  );
}

function noClose(): void {}
