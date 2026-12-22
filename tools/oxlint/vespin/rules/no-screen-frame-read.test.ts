import path from "node:path";
import { fileURLToPath } from "node:url";

import { RuleTester } from "oxlint/plugins-dev";
import { describe, it } from "vitest";

import { noScreenFrameReadRule } from "./no-screen-frame-read.ts";

const REPOSITORY_ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
  "..",
  "..",
);

function at(file: string): string {
  return path.join(REPOSITORY_ROOT, file);
}

const PANEL_FILE = at("packages/panel/src/tasks/example.ts");
const SHARE_FILE = at("packages/panel/src/call/screen-share.ts");
const PANEL_CALL_FILE = at("packages/panel/src/call/call-video.tsx");
const UI_CALL_FILE = at("packages/ui/src/components/call/call-tile.tsx");
const DESKTOP_CALL_FILE = at("apps/desktop/src/renderer/call/call-window-card.tsx");
const DESKTOP_CALL_WINDOW = at("apps/desktop/src/main/window/call-window.ts");
const DICTATION_FILE = at("packages/panel/src/tasks/use-dictation.ts");
const DESKTOP_DISPLAY_MEDIA = at("apps/desktop/src/main/screen-share/display-media.ts");
const DESKTOP_MAIN_FILE = at("apps/desktop/src/main/window/example.ts");
const TOOL_FILE = at("scripts/example.ts");

const DISPLAY = "const stream = await navigator.mediaDevices.getDisplayMedia({ video: true });";
const PICKER =
  'import { desktopCapturer } from "electron";\nconst sources = await desktopCapturer.getSources({ types: ["screen"] });\nconst previews = sources.map((source) => source.thumbnail.toDataURL());';
const DRAW = 'canvas.getContext("2d").drawImage(video, 0, 0);';

RuleTester.describe = describe;
RuleTester.it = it;

const tester = new RuleTester();

tester.run("no-screen-frame-read", noScreenFrameReadRule, {
  valid: [
    { code: DISPLAY, filename: SHARE_FILE },
    { code: `${DRAW}\ncanvas.toBlob(save);`, filename: PANEL_FILE },
    { code: PICKER, filename: DESKTOP_DISPLAY_MEDIA },
    { code: "const recorder = new MediaRecorder(microphone);", filename: DICTATION_FILE },
    { code: "const recorder = new MediaRecorder(stream);", filename: TOOL_FILE },
    {
      code: "video.srcObject = stream;\npeer.addTrack(stream.getVideoTracks()[0], stream);",
      filename: PANEL_CALL_FILE,
    },
  ],
  invalid: [
    {
      code: DISPLAY,
      filename: PANEL_CALL_FILE,
      errors: [{ messageId: "displayMediaOutsideShare", data: { name: "getDisplayMedia" } }],
    },
    {
      code: 'const capture = Reflect.get(navigator.mediaDevices, "getDisplayMedia");',
      filename: PANEL_FILE,
      errors: [{ messageId: "displayMediaOutsideShare", data: { name: "getDisplayMedia" } }],
    },
    {
      code: "const { getDisplayMedia } = navigator.mediaDevices;",
      filename: PANEL_FILE,
      errors: [{ messageId: "displayMediaOutsideShare", data: { name: "getDisplayMedia" } }],
    },
    {
      code: [
        "const recorder = new MediaRecorder(stream);",
        "const still = new ImageCapture(track);",
        "const reader = new MediaStreamTrackProcessor({ track });",
        "const frame = new VideoFrame(video);",
        "const copy = video.captureStream();",
      ].join("\n"),
      filename: SHARE_FILE,
      errors: [
        { messageId: "frameRead", data: { name: "MediaRecorder" } },
        { messageId: "frameRead", data: { name: "ImageCapture" } },
        { messageId: "frameRead", data: { name: "MediaStreamTrackProcessor" } },
        { messageId: "frameRead", data: { name: "VideoFrame" } },
        { messageId: "frameRead", data: { name: "captureStream" } },
      ],
    },
    {
      code: "const recorder = new globalThis.MediaRecorder(stream);\nconst frame: VideoFrame = next;",
      filename: PANEL_FILE,
      errors: [
        { messageId: "frameRead", data: { name: "MediaRecorder" } },
        { messageId: "frameRead", data: { name: "VideoFrame" } },
      ],
    },
    {
      code: "const still = new ImageCapture(track);",
      filename: DICTATION_FILE,
      errors: [{ messageId: "frameRead", data: { name: "ImageCapture" } }],
    },
    {
      code: DRAW,
      filename: PANEL_CALL_FILE,
      errors: [{ messageId: "callCanvasRead", data: { name: "drawImage" } }],
    },
    {
      code: "canvas.toBlob(save);\nconst url = canvas.toDataURL();",
      filename: UI_CALL_FILE,
      errors: [
        { messageId: "callCanvasRead", data: { name: "toBlob" } },
        { messageId: "callCanvasRead", data: { name: "toDataURL" } },
      ],
    },
    {
      code: 'const url = canvas["toDataURL"]();',
      filename: DESKTOP_CALL_FILE,
      errors: [{ messageId: "callCanvasRead", data: { name: "toDataURL" } }],
    },
    {
      code: PICKER,
      filename: DESKTOP_MAIN_FILE,
      errors: [
        { messageId: "desktopCapturerOutsideHandler", data: { name: "desktopCapturer" } },
        { messageId: "desktopCapturerOutsideHandler", data: { name: "desktopCapturer" } },
      ],
    },
    {
      code: PICKER,
      filename: DESKTOP_CALL_WINDOW,
      errors: [
        { messageId: "desktopCapturerOutsideHandler", data: { name: "desktopCapturer" } },
        { messageId: "desktopCapturerOutsideHandler", data: { name: "desktopCapturer" } },
        { messageId: "callCanvasRead", data: { name: "toDataURL" } },
      ],
    },
    {
      code: DRAW,
      filename: DESKTOP_CALL_WINDOW,
      errors: [{ messageId: "callCanvasRead", data: { name: "drawImage" } }],
    },
  ],
});
