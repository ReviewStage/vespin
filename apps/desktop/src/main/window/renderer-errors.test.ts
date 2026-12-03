import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { afterEach, test } from "vitest";
import { reportRendererErrors } from "./renderer-errors";

class FakeWindow {
  readonly webContents: InstanceType<typeof EventEmitter> & { getURL: () => string };
  constructor(url: string) {
    this.webContents = Object.assign(new EventEmitter(), { getURL: () => url });
  }
  log(level: string, message: string): void {
    this.webContents.emit("console-message", {
      level,
      message,
      lineNumber: 12,
      sourceId: "file:///Applications/Vespin.app/renderer/index.js",
    });
  }
}

const electronApp = new EventEmitter();

afterEach(() => {
  electronApp.removeAllListeners();
});

function open(document: string): InstanceType<typeof FakeWindow> {
  const window = new FakeWindow(`file:///Applications/Vespin.app/renderer/${document}`);
  electronApp.emit("browser-window-created", {}, window);

  return window;
}

test("an error naming an access token says only that one happened, and none of its words", () => {
  const lines: string[] = [];
  reportRendererErrors((line) => lines.push(line), electronApp);

  open("index.html").log(
    "error",
    "GET https://service.example.test/v1/validate?access_token=eyJhbGciOi.secret 401",
  );

  assert.deepEqual(lines, [
    "renderer error in index.html, withheld because it names an access token",
  ]);
});
