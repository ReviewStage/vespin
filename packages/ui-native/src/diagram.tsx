import {
  DIAGRAM_ROLE,
  DIAGRAM_WORDS,
  type DiagramRole,
  diagramAlt,
  diagramThemeVariablesOf,
} from "@repo/features/mermaid-diagram";
import {
  createContext,
  type ReactElement,
  type ReactNode,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { StyleSheet, useColorScheme, View } from "react-native";
import { WebView, type WebViewMessageEvent, type WebViewNavigation } from "react-native-webview";
import {
  DIAGRAM_ANSWER,
  type DiagramAnswer,
  diagramAnswerOf,
  diagramAskScript,
  diagramDocument,
} from "./diagram-page.js";
import type { MediaSize } from "./media-frame.js";
import { NativeText as Text } from "./native-text.js";
import { Press } from "./press.js";
import { useRecycledRowState } from "./recycled-row.js";
import { type BrandColors, useColors } from "./tokens/colors.js";
import { LAYOUT_SIZE, SPACE } from "./tokens/space.js";
import { ROLE_SIZE } from "./tokens/type.js";

const HANDED_IN = "about:blank";

const EVERY_ADDRESS = ["*"];

const HELD_PICTURES = 32;

const ROLE_COLOR = {
  [DIAGRAM_ROLE.GROUND]: "GROUND",
  [DIAGRAM_ROLE.WORDS]: "TEXT",
  [DIAGRAM_ROLE.LINES]: "TEXT_MUTED",
  [DIAGRAM_ROLE.BOX]: "CHIP",
  [DIAGRAM_ROLE.RAISED]: "CHIP_HOVER",
  [DIAGRAM_ROLE.EDGE]: "CHIP_EDGE_STRONG",
  [DIAGRAM_ROLE.GROUP]: "WELL",
  [DIAGRAM_ROLE.GROUP_EDGE]: "CHIP_EDGE",
} as const satisfies Record<DiagramRole, keyof BrandColors>;

const styles = StyleSheet.create({
  renderer: {
    position: "absolute",
    width: LAYOUT_SIZE.HIDDEN_VIEW,
    height: LAYOUT_SIZE.HIDDEN_VIEW,
    opacity: 0,
    pointerEvents: "none",
  },
  head: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  card: { gap: SPACE.S1 },
});

export interface DiagramPicture {
  readonly source: string;
  readonly size: MediaSize;
}

export type DiagramDrawing = DiagramPicture | null | undefined;

const drawn = new Map<BrandColors, Map<string, DiagramPicture | null>>();

const listeners = new Set<() => void>();

function subscribe(listener: () => void): () => void {
  listeners.add(listener);

  return () => listeners.delete(listener);
}

function keep(palette: BrandColors, code: string, drawing: DiagramPicture | null): void {
  const held = drawn.get(palette) ?? new Map<string, DiagramPicture | null>();
  held.delete(code);
  held.set(code, drawing);

  for (const oldest of held.keys()) {
    if (held.size <= HELD_PICTURES) break;
    held.delete(oldest);
  }

  drawn.set(palette, held);

  for (const listener of listeners) listener();
}

interface Asked {
  readonly id: number;
  readonly code: string;
  readonly palette: BrandColors;
  readonly dark: boolean;
}

interface DiagramPage {
  readonly injectJavaScript: (script: string) => void;
}

interface DiagramAsking {
  readonly palette: BrandColors;
  readonly ask: (code: string) => void;
}

const DiagramAskContext = createContext<DiagramAsking | undefined>(undefined);

function staysHandedIn(request: WebViewNavigation): boolean {
  return request.url === HANDED_IN;
}

function drawingQueue() {
  const waiting: Asked[] = [];
  let ready = false;
  let gone = false;
  let page: DiagramPage | null = null;
  let drawing: Asked | undefined;
  let next = 0;

  const pump = () => {
    if (!ready || page === null || drawing !== undefined) return;
    const asked = waiting.shift();

    if (asked === undefined) return;
    drawing = asked;
    const { palette } = asked;
    const theme = diagramThemeVariablesOf((role) => palette[ROLE_COLOR[role]], asked.dark);
    page.injectJavaScript(diagramAskScript({ id: asked.id, code: asked.code, theme }));
  };

  return {
    hold: (view: DiagramPage | null) => {
      page = view;
      pump();
    },
    ask: (code: string, palette: BrandColors, dark: boolean) => {
      if (drawn.get(palette)?.has(code) === true) return;

      if (gone) {
        keep(palette, code, null);

        return;
      }

      if (drawing?.code === code && drawing.palette === palette) return;

      if (waiting.some((each) => each.code === code && each.palette === palette)) return;
      next += 1;
      waiting.push({ id: next, code, palette, dark });
      pump();
    },
    answered: (answer: DiagramAnswer) => {
      if (answer.kind === DIAGRAM_ANSWER.READY) {
        ready = true;
      } else if (drawing !== undefined && answer.id === drawing.id) {
        const picture =
          answer.kind === DIAGRAM_ANSWER.DRAWN
            ? { source: answer.picture, size: { width: answer.width, height: answer.height } }
            : null;

        keep(drawing.palette, drawing.code, picture);
        drawing = undefined;
      }

      pump();
    },
    lost: () => {
      const held = drawing === undefined ? waiting.splice(0) : [drawing, ...waiting.splice(0)];
      drawing = undefined;
      ready = false;
      gone = true;

      for (const each of held) keep(each.palette, each.code, null);
    },
  };
}

let sealedDocument: string | undefined;

function mermaidSource(): string {
  // SAFETY: the app's Babel config makes this module's value Mermaid's words, one string (`apps/mobile/babel.config.js`).
  return require("mermaid/dist/mermaid.min.js") as string;
}

function sealedPage(): string {
  sealedDocument ??= diagramDocument(mermaidSource());

  return sealedDocument;
}

export function DiagramRenderer({ children }: { readonly children: ReactNode }) {
  const palette = useColors();
  const [queue] = useState(drawingQueue);
  const [needed, setNeeded] = useState(false);
  const dark = useColorScheme() === "dark";

  const ask = (code: string) => {
    if (drawn.get(palette)?.has(code) === true) return;
    setNeeded(true);
    queue.ask(code, palette, dark);
  };

  return (
    <DiagramAskContext value={{ palette, ask }}>
      {children}
      {needed ? (
        <WebView
          ref={(view) => queue.hold(view)}
          source={{ html: sealedPage() }}
          originWhitelist={EVERY_ADDRESS}
          onShouldStartLoadWithRequest={staysHandedIn}
          onMessage={(event: WebViewMessageEvent): void => {
            const answer = diagramAnswerOf(event.nativeEvent.data);

            if (answer !== undefined) queue.answered(answer);
          }}
          onError={queue.lost}
          onContentProcessDidTerminate={queue.lost}
          javaScriptEnabled
          domStorageEnabled={false}
          cacheEnabled={false}
          incognito
          allowsLinkPreview={false}
          allowFileAccess={false}
          setSupportMultipleWindows={false}
          style={styles.renderer}
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
        />
      ) : null}
    </DiagramAskContext>
  );
}

function useDiagram(code: string): DiagramDrawing {
  const asking = useContext(DiagramAskContext);

  const held = useSyncExternalStore(subscribe, () =>
    asking === undefined ? undefined : drawn.get(asking.palette)?.get(code),
  );

  useEffect(() => {
    if (held === undefined) asking?.ask(code);
  }, [asking, code, held]);

  return asking === undefined ? null : held;
}

interface HeldDrawings {
  readonly palette: BrandColors | undefined;
  readonly drawings: ReadonlyMap<string, DiagramPicture | null>;
}

const NOTHING_HELD: HeldDrawings = { palette: undefined, drawings: new Map() };

export function useDiagramPictures(codes: readonly string[]): (code: string) => DiagramDrawing {
  const asking = useContext(DiagramAskContext);
  const [held, setHeld] = useState(NOTHING_HELD);
  const taken = useRef(NOTHING_HELD);

  useEffect(() => {
    if (asking === undefined || codes.length === 0) return;
    const { palette } = asking;
    const wanted = new Set(codes);

    const take = () => {
      const same = taken.current.palette === palette;
      const still = same ? [...taken.current.drawings].filter(([code]) => wanted.has(code)) : [];
      const before = new Map(still);
      const kept = drawn.get(palette);

      const fresh = [...wanted].flatMap((code) => {
        const drawing = kept?.get(code);

        return drawing === undefined || before.get(code) === drawing
          ? []
          : [[code, drawing] as const];
      });

      if (same && fresh.length === 0 && still.length === taken.current.drawings.size) return;
      taken.current = { palette, drawings: new Map([...before, ...fresh]) };
      setHeld(taken.current);
    };

    const unsubscribe = subscribe(take);
    take();

    for (const code of codes) {
      if (!taken.current.drawings.has(code)) asking.ask(code);
    }

    return unsubscribe;
  }, [asking, codes]);

  return useMemo(() => {
    const palette = asking?.palette;

    return (code: string) => {
      if (palette === undefined) return null;

      return held.palette === palette ? held.drawings.get(code) : undefined;
    };
  }, [asking, held]);
}

export function DiagramBlock({
  code,
  picture,
  codeView,
}: {
  readonly code: string;
  readonly picture: (drawing: DiagramPicture | undefined, alt: string) => ReactElement;
  readonly codeView: ReactElement;
}) {
  const colors = useColors();
  const drawing = useDiagram(code);
  const [showingCode, setShowingCode] = useRecycledRowState(false);

  if (drawing === null) return codeView;

  return (
    <View style={styles.card}>
      <View style={styles.head}>
        <Text
          style={{ fontSize: ROLE_SIZE.ROW_LINE, color: colors.TEXT_MUTED }}
          accessibilityRole="header"
        >
          {DIAGRAM_WORDS.HEAD}
        </Text>
        {drawing === undefined ? null : (
          <Press onPress={() => setShowingCode(!showingCode)} accessibilityRole="button">
            <Text style={{ fontSize: ROLE_SIZE.ROW_LINE, color: colors.TEXT, fontWeight: "500" }}>
              {showingCode ? DIAGRAM_WORDS.SHOW_DIAGRAM : DIAGRAM_WORDS.SHOW_CODE}
            </Text>
          </Press>
        )}
      </View>
      {showingCode ? codeView : picture(drawing, diagramAlt(code))}
    </View>
  );
}
