import {
  PAGE_OUTLINE_ACT,
  PAGE_OUTLINE_TYPE,
  type PageOutlineAsk,
} from "@repo/features/page-outline";
import {
  PAGE_PICK_ACT,
  PAGE_PICK_TYPE,
  type PageMark,
  type PagePickAsk,
  type PagePicked,
  pagePickAnswerSchema,
} from "@repo/features/page-pick";
import {
  PAGE_THEME_SCHEME,
  PAGE_THEME_VARIABLE,
  type PageTheme,
  type PageThemeVariable,
} from "@repo/features/page-theme";
import { sealedPageDocument } from "@repo/features/sealed-page";
import { Option, Schema } from "effect";
import {
  type ComponentType,
  Fragment,
  type RefAttributes,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  ActivityIndicator,
  Animated,
  Linking,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  StyleSheet,
  useColorScheme,
  useWindowDimensions,
  View,
} from "react-native";
import {
  WebView,
  type WebViewMessageEvent,
  type WebViewNavigation,
  type WebViewProps,
} from "react-native-webview";
import { ReplayPrivate } from "./replay-private.js";
import { type BrandColors, useColors } from "./tokens/colors.js";
import { LAYOUT_MARGIN, RADIUS, READING_WIDTH } from "./tokens/space.js";
import { TEXT_SIZE } from "./tokens/type.js";

const HANDED_IN = "about:blank";

const EVERY_ADDRESS = ["*"];

const CHART_INKS = ["#2f9bd8", "#8b6cd9", "#2e9e6a", "#cd5394", "#868b94"] as const;

const FONT = {
  SANS: "-apple-system, system-ui, sans-serif",
  MONO: "ui-monospace, Menlo, monospace",
} as const;

const PAGE_INSET = `${String(LAYOUT_MARGIN.WIDE)}px`;

const PAGE_NARROW_INSET = `${String(LAYOUT_MARGIN.NARROW)}px`;

const REVEAL_MS = 200;

function startingDocument(title: string): string {
  return `<title>${title}</title>`;
}

const PAGE_MENU = {
  COMMENT: "comment",
} as const;

const PAGE_MENU_SET = {
  PLAIN: "plain",
  COMMENT: "comment",
} as const;

const PAGE_MENU_ITEMS = [{ label: "Comment", key: PAGE_MENU.COMMENT }];

const decodePick = Schema.decodeUnknownOption(Schema.fromJsonString(pagePickAnswerSchema));

interface PageView {
  readonly injectJavaScript: (script: string) => void;
}

const PageWebView: ComponentType<WebViewProps & RefAttributes<PageView>> = WebView;

function askScript(ask: PagePickAsk | PageOutlineAsk): string {
  return `window.postMessage(${JSON.stringify(ask)}, "*"); true;`;
}

const LOADING_HEARD = "Loading";

const styles = StyleSheet.create({
  page: { flex: 1 },
  loading: { ...StyleSheet.absoluteFill, alignItems: "center", justifyContent: "center" },
});

function themeOf(colors: BrandColors, dark: boolean): PageTheme {
  const [chart1, chart2, chart3, chart4, chart5] = CHART_INKS;

  const variables: Record<PageThemeVariable, string> = {
    [PAGE_THEME_VARIABLE.BACKGROUND]: colors.GROUND,
    [PAGE_THEME_VARIABLE.FOREGROUND]: colors.TEXT,
    [PAGE_THEME_VARIABLE.MUTED_FOREGROUND]: colors.TEXT_MUTED,
    [PAGE_THEME_VARIABLE.SURFACE]: colors.SURFACE,
    [PAGE_THEME_VARIABLE.WELL]: colors.WELL,
    [PAGE_THEME_VARIABLE.BORDER]: colors.CHIP_EDGE,
    [PAGE_THEME_VARIABLE.BORDER_STRONG]: colors.TEXT_MUTED,
    [PAGE_THEME_VARIABLE.ACCENT]: colors.ACCENT,
    [PAGE_THEME_VARIABLE.ACCENT_FOREGROUND]: colors.ON_ACCENT,
    [PAGE_THEME_VARIABLE.ACCENT_TEXT]: colors.ACCENT_TEXT,
    [PAGE_THEME_VARIABLE.SUCCESS]: colors.COMPLETE,
    [PAGE_THEME_VARIABLE.WARNING]: colors.ATTENTION,
    [PAGE_THEME_VARIABLE.DANGER]: colors.DANGER,
    [PAGE_THEME_VARIABLE.CHART_1]: chart1,
    [PAGE_THEME_VARIABLE.CHART_2]: chart2,
    [PAGE_THEME_VARIABLE.CHART_3]: chart3,
    [PAGE_THEME_VARIABLE.CHART_4]: chart4,
    [PAGE_THEME_VARIABLE.CHART_5]: chart5,
    [PAGE_THEME_VARIABLE.FONT_SANS]: FONT.SANS,
    [PAGE_THEME_VARIABLE.FONT_MONO]: FONT.MONO,
    [PAGE_THEME_VARIABLE.TEXT_SIZE]: `${String(TEXT_SIZE.BODY)}px`,
    [PAGE_THEME_VARIABLE.TEXT_LEADING]: "1.5",
    [PAGE_THEME_VARIABLE.RADIUS]: `${String(RADIUS.M)}px`,
    [PAGE_THEME_VARIABLE.READING_WIDTH]: `${String(READING_WIDTH)}px`,
    [PAGE_THEME_VARIABLE.SCROLLBAR]: colors.FILL_STRONG,
  };

  return {
    scheme: dark ? PAGE_THEME_SCHEME.DARK : PAGE_THEME_SCHEME.LIGHT,
    variables,
    inset: PAGE_INSET,
    narrowInset: PAGE_NARROW_INSET,
  };
}

function textScaleScript(fontScale: number): string {
  const percent = `${String(Math.round(fontScale * 100))}%`;

  return `(function () {
  var scale = function () { document.documentElement.style.webkitTextSizeAdjust = ${JSON.stringify(percent)}; };
  if (document.documentElement) scale(); else document.addEventListener("DOMContentLoaded", scale);
})();
true;`;
}

function placeKeptScript(top: number): string {
  return `(function () {
  var place = function () { window.scrollTo(0, ${String(top)}); };
  document.addEventListener("DOMContentLoaded", place);
  window.addEventListener("load", place);
})();
true;`;
}

function staysSealed(request: WebViewNavigation): boolean {
  if (request.url === HANDED_IN) return true;

  if (request.navigationType === "click" && /^https?:\/\//u.test(request.url)) {
    Linking.openURL(request.url).catch((cause: unknown) =>
      console.error("The page's link did not open.", cause),
    );
  }

  return false;
}

type SealedPageProps = {
  readonly html: string | undefined;
  readonly title: string;
  readonly onLoaded?: (() => void) | undefined;
  readonly section?: string | undefined;
  readonly marks?: readonly PageMark[] | undefined;
  readonly onComment?: ((picked: PagePicked) => void) | undefined;
  readonly onOpenMark?: ((path: string) => void) | undefined;
};

function PageLoading({
  loaded,
  onGone,
}: {
  readonly loaded: boolean;
  readonly onGone: () => void;
}) {
  const colors = useColors();
  const [shown] = useState(() => new Animated.Value(1));

  useEffect(() => {
    if (!loaded) return;

    Animated.timing(shown, { toValue: 0, duration: REVEAL_MS, useNativeDriver: true }).start(
      onGone,
    );
  }, [loaded, shown, onGone]);

  return (
    <Animated.View
      pointerEvents="none"
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={LOADING_HEARD}
      style={[styles.loading, { backgroundColor: colors.GROUND, opacity: shown }]}
    >
      <ActivityIndicator color={colors.TEXT_MUTED} />
    </Animated.View>
  );
}

function usePageComments(
  { marks, onComment, onOpenMark }: Pick<SealedPageProps, "marks" | "onComment" | "onOpenMark">,
  loads: number,
) {
  const view = useRef<PageView>(null);
  const selected = useRef<PagePicked | undefined>(undefined);

  const ask = useCallback(
    (message: PagePickAsk) => view.current?.injectJavaScript(askScript(message)),
    [],
  );

  useEffect(() => {
    if (loads === 0 || marks === undefined) return;
    ask({ type: PAGE_PICK_TYPE, act: PAGE_PICK_ACT.MARK, marks });
  }, [ask, loads, marks]);

  const loadStarted = () => {
    selected.current = undefined;
  };

  const heard = (event: WebViewMessageEvent) => {
    const said = Option.getOrUndefined(decodePick(event.nativeEvent.data));

    if (said === undefined) return;

    if ("selected" in said) selected.current = said.selected ?? undefined;
    else if ("opened" in said) onOpenMark?.(said.opened);
  };

  const menuPressed = (event: { readonly nativeEvent: { readonly key: string } }) => {
    const { key } = event.nativeEvent;

    if (key !== PAGE_MENU.COMMENT || selected.current === undefined) return;
    onComment?.(selected.current);
    ask({ type: PAGE_PICK_TYPE, act: PAGE_PICK_ACT.UNSELECT });
  };

  const picks = marks !== undefined || onComment !== undefined || onOpenMark !== undefined;

  return {
    picks,
    view,
    webView: {
      onLoadStart: loadStarted,
      ...(picks ? { onMessage: heard } : undefined),
      ...(onComment === undefined
        ? undefined
        : { menuItems: PAGE_MENU_ITEMS, onCustomMenuSelection: menuPressed }),
    } satisfies WebViewProps,
  };
}

interface PageDrawn {
  readonly html: string | undefined;
  readonly placed: number;
}

function SealedPageAt({
  html,
  title,
  onLoaded,
  section,
  fontScale,
  ...comments
}: SealedPageProps & { readonly fontScale: number }) {
  const colors = useColors();
  const dark = useColorScheme() === "dark";
  const [loads, setLoads] = useState(0);
  const loaded = loads > 0;
  const { picks, view, webView } = usePageComments(comments, loads);
  const [revealed, setRevealed] = useState(false);
  const reveal = useCallback(() => setRevealed(true), []);
  const starting = `vespin-starting-${useId()}`;
  const [{ html: drawn, placed }, setDrawn] = useState<PageDrawn>({ html, placed: 0 });
  const scrolled = useRef(0);
  const sectionShown = useRef(false);

  useEffect(() => {
    if (html === undefined) return;
    setDrawn((was) =>
      was.html === html ? was : { html, placed: was.html === undefined ? 0 : scrolled.current },
    );
  }, [html]);

  const scrollMoved = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    const { contentOffset, contentInset } = event.nativeEvent;
    scrolled.current = Math.max(0, contentOffset.y + contentInset.top);
  };

  const document = useMemo(
    () => sealedPageDocument(drawn ?? startingDocument(starting), themeOf(colors, dark), { picks }),
    [drawn, starting, colors, dark, picks],
  );

  const loadEnded = (event: { readonly nativeEvent: { readonly title: string } }) => {
    if (drawn === undefined || event.nativeEvent.title === starting) return;
    setLoads((was) => was + 1);

    if (!loaded) onLoaded?.();

    if (section !== undefined && !sectionShown.current) {
      sectionShown.current = true;
      view.current?.injectJavaScript(
        askScript({
          type: PAGE_OUTLINE_TYPE,
          act: PAGE_OUTLINE_ACT.REVEAL,
          anchor: section,
          smooth: false,
        }),
      );
    }
  };

  return (
    <View style={styles.page}>
      <ReplayPrivate style={styles.page}>
        <PageWebView
          ref={view}
          {...webView}
          source={{ html: document }}
          injectedJavaScriptBeforeContentLoaded={
            placed === 0
              ? textScaleScript(fontScale)
              : `${textScaleScript(fontScale)}\n${placeKeptScript(placed)}`
          }
          onScroll={scrollMoved}
          originWhitelist={EVERY_ADDRESS}
          onShouldStartLoadWithRequest={staysSealed}
          onLoadEnd={loadEnded}
          onContentProcessDidTerminate={() => setLoads((was) => Math.max(was, 1))}
          javaScriptEnabled
          domStorageEnabled={false}
          cacheEnabled={false}
          incognito
          allowsLinkPreview={false}
          allowFileAccess={false}
          allowsInlineMediaPlayback
          setSupportMultipleWindows={false}
          directionalLockEnabled
          decelerationRate="normal"
          contentInsetAdjustmentBehavior="automatic"
          style={[styles.page, { backgroundColor: colors.GROUND }]}
          accessibilityLabel={title}
          accessibilityElementsHidden={!revealed}
          importantForAccessibility={revealed ? "auto" : "no-hide-descendants"}
        />
      </ReplayPrivate>
      {revealed ? null : <PageLoading loaded={loaded} onGone={reveal} />}
    </View>
  );
}

export function SealedPage({ html, title, onLoaded, section, ...comments }: SealedPageProps) {
  const { fontScale } = useWindowDimensions();

  return (
    <Fragment key={comments.onComment === undefined ? PAGE_MENU_SET.PLAIN : PAGE_MENU_SET.COMMENT}>
      <SealedPageAt
        key={fontScale}
        html={html}
        title={title}
        onLoaded={onLoaded}
        section={section}
        fontScale={fontScale}
        {...comments}
      />
    </Fragment>
  );
}
