import { EventEmitter } from "node:events";
import { WINDOW_LINE } from "@repo/host/bridge-channels";
import { Context } from "effect";
import { expect, test, vi } from "vitest";
import type { PostToHost } from "../../host/desktop-host";
import { forwardWindowLines } from "./window-lines";

test("a page gone before its host stands has its ports closed, and connects nothing", () => {
  const ipcMain = new EventEmitter();
  const waiting: ((post: PostToHost) => void)[] = [];
  const post = vi.fn<PostToHost>();
  const port = { close: vi.fn() };
  let gone = false;
  const sender = Object.assign(new EventEmitter(), { id: 1, isDestroyed: () => gone });

  forwardWindowLines({
    // SAFETY: a line only listens on this emitter.
    ipcMain: ipcMain as never,
    trustedSender: () => true,
    panels: { owns: () => true, fullScreen: () => false },
    // SAFETY: a line asks the host only for these two.
    host: {
      onceStood: (then: (typeof waiting)[number]) => waiting.push(then),
      tell: vi.fn(),
    } as never,
    // SAFETY: a page that is gone reaches no platform port.
    platformPort: {} as never,
    services: Context.empty(),
    connecting: () => undefined,
  });

  ipcMain.emit(WINDOW_LINE, { sender, ports: [port], senderFrame: { parent: null } });
  expect(waiting).toHaveLength(1);
  expect(port.close).not.toHaveBeenCalled();
  gone = true;

  for (const then of waiting) then(post);
  expect(port.close).toHaveBeenCalledTimes(1);
  expect(post).not.toHaveBeenCalled();
});
