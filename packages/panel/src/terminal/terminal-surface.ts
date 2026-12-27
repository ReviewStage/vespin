import { onDrawnThemeChange } from "@repo/ui/appearance";
import { REPLAY_LEFT_OUT } from "@repo/ui/session-replay-marks";
import { FitAddon } from "@xterm/addon-fit";
import { SearchAddon } from "@xterm/addon-search";
import { Unicode11Addon } from "@xterm/addon-unicode11";
import { WebLinksAddon } from "@xterm/addon-web-links";
import { WebglAddon } from "@xterm/addon-webgl";
import { Terminal } from "@xterm/xterm";
import { adoptInlineStyles } from "./adopted-styles.js";
import {
  TERMINAL_FIND,
  type TerminalFind,
  type TerminalFindWay,
  type TerminalHandle,
  type TerminalProps,
} from "./contract.js";
import { TERMINAL_KEY, terminalKey } from "./terminal-keys.js";
import { terminalFindTints, terminalTheme } from "./terminal-theme.js";

const SURFACE_CLASS = "terminal-surface";

const FONT_TOKEN = "--ui-font-mono";
const FALLBACK_FONT = "monospace";

const TERMINAL_LOOK = {
  fontSize: 12,
  lineHeight: 1.4,
  cursorBlink: false,
  cursorStyle: "block",
  scrollback: 10_000,
  minimumContrastRatio: 4.5,
  macOptionIsMeta: false,
  macOptionClickForcesSelection: true,
  allowProposedApi: true,
} as const;

const UNICODE_VERSION = "11";

function loadWebgl(terminal: Terminal): WebglAddon | undefined {
  if (!("WebGL2RenderingContext" in window)) return undefined;
  const webgl = new WebglAddon();

  try {
    terminal.loadAddon(webgl);

    return webgl;
  } catch {
    webgl.dispose();

    return undefined;
  }
}

function drawWithWebgl(terminal: Terminal, dom: () => void): void {
  const webgl = loadWebgl(terminal);

  if (webgl === undefined) {
    dom();

    return;
  }

  webgl.onContextLoss(() => {
    webgl.dispose();
    dom();
  });
}

function scrollbackFind(terminal: Terminal, host: Element): TerminalFind {
  const search = new SearchAddon({ highlightLimit: FIND_LIMIT });
  terminal.loadAddon(search);
  let last = "";

  const options = (way: TerminalFindWay) => {
    const { match, current } = terminalFindTints(host);

    return {
      incremental: way === TERMINAL_FIND.TYPED,
      decorations: {
        matchBackground: match,
        matchOverviewRuler: match,
        activeMatchBackground: current,
        activeMatchColorOverviewRuler: current,
      },
    };
  };

  return {
    find: (query, way) => {
      const fresh = way === TERMINAL_FIND.TYPED && (last === "" || !query.startsWith(last));
      last = query;

      if (way === TERMINAL_FIND.PREVIOUS || fresh) search.findPrevious(query, options(way));
      else search.findNext(query, options(way));
    },
    clear: () => {
      last = "";
      search.clearDecorations();
      terminal.clearSelection();
    },
    onTally: (listener) => {
      const heard = search.onDidChangeResults(({ resultIndex, resultCount }) =>
        listener({ count: resultCount, at: resultIndex, more: resultCount >= FIND_LIMIT }),
      );

      return () => heard.dispose();
    },
    selection: () => terminal.getSelection(),
  };
}

const FIND_LIMIT = 1_000;

function monospaceFont(host: Element): string {
  return getComputedStyle(host).getPropertyValue(FONT_TOKEN).trim() || FALLBACK_FONT;
}

function faceLoaded(face: string): boolean {
  return !("fonts" in document) || document.fonts.check(face);
}

function onFaceLanded(face: string, then: () => void): void {
  document.fonts.load(face).then(then, () => undefined);
}

function hasRoom(element: HTMLElement): boolean {
  return element.isConnected && element.clientWidth > 0 && element.clientHeight > 0;
}

export function createTerminal(props: TerminalProps): TerminalHandle {
  const screen = document.createElement("div");
  screen.classList.add(REPLAY_LEFT_OUT);
  screen.classList.add(SURFACE_CLASS);
  const stopAdopting = adoptInlineStyles(screen);
  const terminal = new Terminal({ ...TERMINAL_LOOK, convertEol: props.convertEol });
  terminal.attachCustomKeyEventHandler((event) => {
    const key = terminalKey(event);

    if (key.kind === TERMINAL_KEY.SHELL) return true;

    if (key.kind === TERMINAL_KEY.SEND && event.type === "keydown") {
      event.preventDefault();
      event.stopPropagation();
      terminal.input(key.data, true);
    }

    return false;
  });
  const fit = new FitAddon();
  terminal.loadAddon(fit);
  terminal.loadAddon(new Unicode11Addon());
  terminal.unicode.activeVersion = UNICODE_VERSION;
  terminal.loadAddon(
    new WebLinksAddon((event, url) => {
      if (event.metaKey) props.onLink(url);
    }),
  );
  const find = scrollbackFind(terminal, screen);
  let dimmed = false;
  let contrast: number = TERMINAL_LOOK.minimumContrastRatio;

  const retheme = () => {
    if (!screen.isConnected) return;
    terminal.options.theme = terminalTheme(screen, dimmed);
    terminal.options.minimumContrastRatio = dimmed ? 1 : contrast;
  };

  let fitted = false;

  const heard = [
    terminal.onData(props.onInput),
    terminal.onResize(({ cols, rows }) => {
      if (fitted) props.onResize({ cols, rows });
    }),
  ];

  const fitNow = () => {
    if (!hasRoom(screen) || fit.proposeDimensions() === undefined) return;
    fit.fit();

    if (fitted) return;
    fitted = true;
    props.onResize({ cols: terminal.cols, rows: terminal.rows });
  };

  let frame: number | undefined;

  const resized = new ResizeObserver(() => {
    if (frame !== undefined) return;
    frame = requestAnimationFrame(() => {
      frame = undefined;
      fitNow();
    });
  });

  resized.observe(screen);
  const stopRetheming = onDrawnThemeChange(retheme);

  let opened = false;
  let disposed = false;

  const open = () => {
    opened = true;
    const family = monospaceFont(screen);
    const face = `${TERMINAL_LOOK.fontSize}px ${family}`;
    const landed = faceLoaded(face);
    terminal.options.fontFamily = landed ? family : FALLBACK_FONT;
    retheme();
    terminal.open(screen);
    drawWithWebgl(terminal, () => {
      contrast = 1;
      retheme();
    });

    if (landed) return;
    onFaceLanded(face, () => {
      if (disposed) return;
      terminal.options.fontFamily = family;
      fitNow();
    });
  };

  return {
    write: (data, written) => terminal.write(data, written),
    attach: (host) => {
      host.append(screen);

      if (!opened) open();
      else {
        retheme();
        terminal.refresh(0, terminal.rows - 1);
      }

      fitNow();
    },
    detach: () => screen.remove(),
    dim: (dim) => {
      dimmed = dim;
      retheme();
    },
    focus: () => terminal.focus(),
    find,
    dispose: () => {
      disposed = true;
      resized.disconnect();

      if (frame !== undefined) cancelAnimationFrame(frame);
      stopRetheming();

      for (const each of heard) each.dispose();
      terminal.dispose();
      stopAdopting();
      screen.remove();
    },
  };
}
