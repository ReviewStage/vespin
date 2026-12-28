import { iosTabOfGroup } from "@repo/features/ios-app-links";
import { PlaceholderScope, WINDOW_SIZE_CLASS, windowSizeClass } from "@repo/ui-native";
import {
  closePanelThread,
  moveThreadPanel,
  openPanelThread,
  type PanelThread,
  type StandingPage,
  type ThreadPageRoute,
  type ThreadPanelRoom,
  type ThreadPanelState,
  threadPanelStart,
} from "@repo/ui-native/thread-panel-model";
import { usePathname, useRouter, useSegments } from "expo-router";
import { useFocusEffect } from "expo-router/react-navigation";
import {
  createContext,
  type ReactNode,
  type RefObject,
  use,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Dimensions, useWindowDimensions } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { notePick } from "./row-picks.js";
import { ManagerThread, THREAD_SURFACES } from "./screens/manager-thread-screens.js";
import { useAppSidebar } from "./sidebar-shown.js";
import { OwnTabContext, tabGroupOf, useOnOwnTab, useOwnTab } from "./tab-route.js";

const THREAD_ROUTE = "/agents/[id]/thread/[root]";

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

function roomAtStart(): ThreadPanelRoom {
  const { width, height } = Dimensions.get("window");

  return {
    collapsed: windowSizeClass(width, height) === WINDOW_SIZE_CLASS.COMPACT,
    upright: width < height,
  };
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
  const { width, height } = useWindowDimensions();
  const upright = width < height;
  const [state, setState] = useState(() => threadPanelStart(roomAtStart()));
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

  const move = useCallback(
    (room: Partial<ThreadPanelRoom>) => {
      const { collapsed, upright: wasUpright } = now.current;
      const to = { collapsed, upright: wasUpright, ...room };
      const next = moveThreadPanel(now.current, to, standing.current);

      if (next.pop) router.back();
      step(next.state, next.push);
    },
    [router, step],
  );

  const onCollapse = useCallback(() => move({ collapsed: true }), [move]);

  const onExpand = useCallback(() => move({ collapsed: false }), [move]);

  useEffect(() => {
    move({ upright });
  }, [move, upright]);

  const appSidebar = useAppSidebar();

  useLayoutEffect(() => {
    move({ collapsed: !appSidebar });
  }, [move, appSidebar]);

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
        <PlaceholderScope surfaces={THREAD_SURFACES}>
          <ManagerThread key={open.root} id={open.agentId} root={open.root} chatBeside />
        </PlaceholderScope>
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
  const appSidebar = useAppSidebar();

  return useCallback(
    (root: string) => {
      notePick();

      if (appSidebar && panel !== undefined) {
        panel.show({ agentId, root, tab });

        return;
      }

      router.push({ pathname: onOwnTab(THREAD_ROUTE), params: { id: agentId, root } });
    },
    [appSidebar, panel, router, onOwnTab, tab, agentId],
  );
}

export function useChatThreadPanel(agentId: string): void {
  const panel = use(ThreadPanelContext);
  const open = panel?.open?.agentId === agentId;
  const close = panel?.close ?? noClose;
  const openNow = useRef(open);

  useEffect(() => {
    openNow.current = open;
  }, [open]);

  useFocusEffect(
    useCallback(
      () => () => {
        if (openNow.current) close();
      },
      [close],
    ),
  );
}

function noClose(): void {}
