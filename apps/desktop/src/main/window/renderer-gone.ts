import type * as Sentry from "@sentry/electron/main";
import type { RenderProcessGoneDetails, WebContents } from "electron";
import { takeWorkingSet } from "./renderer-health";

export const CHILD_PROCESS_REPORTING = {
  events: ["abnormal-exit", "launch-failed", "integrity-failure", "oom"],
  logs: true,
} as const satisfies Parameters<typeof Sentry.childProcessIntegration>[0];

export const SDK_RENDERER_GONE = /^'renderer' process exited with /;

export const WINDOW_KIND = {
  PANEL: "panel",
  CALL: "call",
  PERMISSION_GUIDE: "permission-guide",
  PERMISSION_COACH: "permission-coach",
  INTRODUCTION: "introduction",
} as const;

type WindowKind = (typeof WINDOW_KIND)[keyof typeof WINDOW_KIND];

export interface RendererGone {
  readonly window: WindowKind;
  readonly reason: RenderProcessGoneDetails["reason"];
  readonly exitCode: number;
  readonly workingSetBytes: number | undefined;
  readonly revivalCount: number;
}

export type ReportRendererGone = (gone: RendererGone) => void;

export function rendererGone(
  window: WindowKind,
  page: WebContents,
  details: RenderProcessGoneDetails,
  revivalCount = 0,
): RendererGone {
  return {
    window,
    reason: details.reason,
    exitCode: details.exitCode,
    workingSetBytes: takeWorkingSet(page),
    revivalCount,
  };
}

export function rendererGoneReporter(capture: (event: Sentry.Event) => void): ReportRendererGone {
  return (gone) => {
    if (gone.reason === "clean-exit") return;
    capture({
      level: "error",
      message: `The ${gone.window} window's renderer went (${gone.reason})`,
      fingerprint: ["renderer-gone", gone.window, gone.reason],
      tags: { "window.kind": gone.window, "exit.reason": gone.reason },
      contexts: {
        renderer_gone: {
          exit_code: gone.exitCode,
          working_set_bytes: gone.workingSetBytes ?? null,
          revival_count: gone.revivalCount,
        },
      },
    });
  };
}
