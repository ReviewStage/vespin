import path from "node:path";
import { withoutAccessTokens } from "@repo/features/sentry-breadcrumbs";
import { app, type BrowserWindow } from "electron";

const DEFERRED_RESIZE_NOTICE = "ResizeObserver loop completed with undelivered notifications";

type WindowOpened = (event: Electron.Event, window: BrowserWindow) => void;

interface WindowsOpening {
  on(event: "browser-window-created", listener: WindowOpened): void;
  removeListener(event: "browser-window-created", listener: WindowOpened): void;
}

function documentName(url: string): string {
  return URL.canParse(url) ? path.posix.basename(new URL(url).pathname) : url;
}

function reportErrorsOf(
  window: BrowserWindow,
  report: (line: string) => void,
  reporting: () => boolean,
): void {
  const contents = window.webContents;
  contents.on("console-message", (details) => {
    if (details.level !== "error" || !reporting()) return;

    if (details.message.includes(DEFERRED_RESIZE_NOTICE)) return;
    const page = documentName(contents.getURL());

    const crumb = withoutAccessTokens({
      message: details.message,
      data: { url: details.sourceId },
    });

    if (crumb === null) {
      report(`renderer error in ${page}, withheld because it names an access token`);

      return;
    }

    const source = `${documentName(details.sourceId)}:${details.lineNumber}`;
    report(`renderer error in ${page}: ${details.message} (${source})`);
  });
}

export function reportRendererErrors(
  report: (line: string) => void,
  windows: WindowsOpening = app,
): () => void {
  let reporting = true;
  const opened: WindowOpened = (_event, window) => reportErrorsOf(window, report, () => reporting);
  windows.on("browser-window-created", opened);

  return () => {
    reporting = false;
    windows.removeListener("browser-window-created", opened);
  };
}
