import type { ESTree } from "@oxlint/plugins";
import { defineRule } from "@oxlint/plugins";

import { repositoryPathOf } from "../shared/repository-path.ts";
import {
  allowedFrameReads,
  CALL_CANVAS_READS,
  DESKTOP_CAPTURER,
  DESKTOP_DISPLAY_MEDIA_FILE,
  DISPLAY_MEDIA,
  FRAME_READS,
  isCallSource,
  isScreenFrameWatched,
  SCREEN_SHARE_FILE,
} from "../shared/screen-frame-guard.ts";

const MESSAGE = {
  FRAME_READ: "frameRead",
  DISPLAY_MEDIA: "displayMediaOutsideShare",
  DESKTOP_CAPTURER: "desktopCapturerOutsideHandler",
  CALL_CANVAS_READ: "callCanvasRead",
} as const;

export const noScreenFrameReadRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Keep a shared screen's frames out of JavaScript: capture it in screen-share.ts alone, and hand its track to the WebRTC sender without recording, copying, or drawing a frame.",
    },
    messages: {
      [MESSAGE.FRAME_READ]:
        "`{{name}}` reads or records a media track's frames, which may be a member's shared screen. Hand the track to the WebRTC sender alone; a file that must record a track that is never a capture goes in `tools/oxlint/vespin/screen-frame-reads.json` with its reason.",
      [MESSAGE.DISPLAY_MEDIA]: `\`{{name}}\` captures a member's screen outside \`${SCREEN_SHARE_FILE}\`. Start the share through that file, which hands the track to the WebRTC sender and nowhere else.`,
      [MESSAGE.DESKTOP_CAPTURER]: `\`{{name}}\` reads a member's screens outside \`${DESKTOP_DISPLAY_MEDIA_FILE}\`. List the picker's sources in that file, which answers the display media request and nothing else.`,
      [MESSAGE.CALL_CANVAS_READ]:
        "`{{name}}` copies pixels out of a canvas or video in a call's code, where a shared screen's frames are drawn. Keep the frames in the video element and the WebRTC sender.",
    },
  },
  createOnce(context) {
    let allowed: ReadonlySet<string> = new Set();
    let shares = false;
    let handlesDesktopCapture = false;
    let inCall = false;
    let reported = new Set<number>();

    const check = (node: ESTree.Node, name: string): void => {
      if (reported.has(node.range[0])) return;
      const messageId = FRAME_READS.has(name)
        ? allowed.has(name)
          ? undefined
          : MESSAGE.FRAME_READ
        : name === DISPLAY_MEDIA && !shares
          ? MESSAGE.DISPLAY_MEDIA
          : name === DESKTOP_CAPTURER && !handlesDesktopCapture
            ? MESSAGE.DESKTOP_CAPTURER
            : inCall && CALL_CANVAS_READS.has(name)
              ? MESSAGE.CALL_CANVAS_READ
              : undefined;
      if (messageId === undefined) return;
      reported.add(node.range[0]);
      context.report({ node, messageId, data: { name } });
    };

    return {
      before() {
        const file = repositoryPathOf(context.filename);
        if (!isScreenFrameWatched(file)) return false;
        allowed = allowedFrameReads(file);
        shares = file === SCREEN_SHARE_FILE;
        handlesDesktopCapture = file === DESKTOP_DISPLAY_MEDIA_FILE;
        inCall = isCallSource(file);
        reported = new Set();
        return true;
      },
      Identifier(node) {
        check(node, node.name);
      },
      Literal(node) {
        if (typeof node.value === "string") check(node, node.value);
      },
      TemplateLiteral(node) {
        const [only] = node.quasis;
        if (node.expressions.length === 0 && only?.value.cooked != null)
          check(node, only.value.cooked);
      },
    };
  },
});
