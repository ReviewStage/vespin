import "../src/app/app.css";
import { LIVE_READ } from "@repo/features/live-wire";
import { COMMENT_SUBJECT, IDLE_TASKS_VIEW } from "@repo/features/tasks-view";
import { AttachmentViewer } from "@repo/panel/tasks/attachment-viewer";
import { MediaCommentsProvider } from "@repo/panel/tasks/media-comments-context";
import { fakeActPort } from "@repo/panel/testing/app-bridge";
import { handState } from "@repo/panel/testing/app-state";
import { settle, withQueryClient } from "@repo/panel/testing/copy-feedback";
import { act, createElement as h } from "react";
import { createRoot } from "react-dom/client";
import { expect, onTestFinished, test, vi } from "vitest";
import { page, userEvent } from "vitest/browser";

Object.assign(document.documentElement.dataset, { uiProfile: "web", uiDensity: "compact" });

const PORTRAIT_WEBM =
  "GkXfo59ChoEBQveBAULygQRC84EIQoKEd2VibUKHgQJChYECGFOAZwEAAAAAAAPkEU2bdLpNu4tTq4QVSalmU6yBoU" +
  "27i1OrhBZUrmtTrIHGTbuMU6uEElTDZ1OsggEVTbuMU6uEHFO7a1OsggPO7AEAAAAAAABZAAAAAAAAAAAAAAAAAAAA" +
  "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA" +
  "AAAAAAAAAVSalmoCrXsYMPQkBNgIRMYXZmV0GETGF2ZkSJiECPQAAAAAAAFlSua8quAQAAAAAAAEHXgQFzxYgAAAAA" +
  "AAAAAZyBACK1nIN1bmSIgQCGhVZfVlA4g4EBI+ODhDuaygDgkrCCAYa6ggNMmoECVbCEVbmBARJUw2fQc3PNY8CLY8" +
  "WIAAAAAAAAAAFnyJhFo4dFTkNPREVSRIeLTGF2YyBsaWJ2cHhnyKFFo4hEVVJBVElPTkSHkzAwOjAwOjAxLjAwMDAw" +
  "MDAwMAAfQ7Z1Ql7ngQCjQliBAACAEEkAnQEqhgFMAwvHCIWFiJmEiD+CAAYWBPcGgWSfa9ubJzh7Jzh7Jzh7Jzh7Jz" +
  "h7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7" +
  "Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jz" +
  "h7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7" +
  "Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jz" +
  "h7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7" +
  "Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jz" +
  "h7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7" +
  "Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jz" +
  "h7Jzh7Jy4A5EAcU7trkbuPs4EAt4r3gQHxggFq8IED";

const LANDSCAPE_WEBM =
  "GkXfo59ChoEBQveBAULygQRC84EIQoKEd2VibUKHgQJChYECGFOAZwEAAAAAAAezEU2bdLpNu4tTq4QVSalmU6yBoU" +
  "27i1OrhBZUrmtTrIHGTbuMU6uEElTDZ1OsggEVTbuMU6uEHFO7a1Osgged7AEAAAAAAABZAAAAAAAAAAAAAAAAAAAA" +
  "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA" +
  "AAAAAAAAAVSalmoCrXsYMPQkBNgIRMYXZmV0GETGF2ZkSJiECPQAAAAAAAFlSua8quAQAAAAAAAEHXgQFzxYgAAAAA" +
  "AAAAAZyBACK1nIN1bmSIgQCGhVZfVlA4g4EBI+ODhDuaygDgkrCCBQC6ggLQmoECVbCEVbmBARJUw2fQc3PNY8CLY8" +
  "WIAAAAAAAAAAFnyJhFo4dFTkNPREVSRIeLTGF2YyBsaWJ2cHhnyKFFo4hEVVJBVElPTkSHkzAwOjAwOjAxLjAwMDAw" +
  "MDAwMAAfQ7Z1Ri3ngQCjRieBAACA8MIAnQEqAAXQAgvHCIWFiJmEiD+CAAYWBPcGgWSfa9ubJzh7Jzh7Jzh7Jzh7Jz" +
  "h7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7" +
  "Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jz" +
  "h7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7" +
  "Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jz" +
  "h7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7" +
  "Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jz" +
  "h7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7" +
  "Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jz" +
  "h7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7" +
  "Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jz" +
  "h7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7" +
  "Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jz" +
  "h7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7" +
  "Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jz" +
  "h7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7" +
  "Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jz" +
  "h7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7" +
  "Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jz" +
  "h7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7" +
  "Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jz" +
  "h7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7" +
  "Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jz" +
  "h7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jzh7Jy4A5EAcU7trkbuPs4EAt4r3gQHxggFq8IED";

const CLIPS = [
  { name: "portrait", mediaId: "11111111-1111-4111-8111-111111111111", base64: PORTRAIT_WEBM },
  { name: "landscape", mediaId: "11111111-1111-4111-8111-111111111112", base64: LANDSCAPE_WEBM },
];

const CARD = ".ui-dialog-card";
const VIDEO = ".ui-video-player-video";
const SPEED = 'button[aria-label^="Playback speed"]';

function boxOf(selector: string): DOMRect {
  const found = document.querySelector(selector);

  if (found === null) throw new Error(`no ${selector} drawn`);

  return found.getBoundingClientRect();
}

async function openClip({ name, mediaId, base64 }: (typeof CLIPS)[number]) {
  localStorage.clear();
  await page.viewport(1200, 800);
  fakeActPort({});
  handState(
    {},
    {
      tasks: IDLE_TASKS_VIEW,
      [LIVE_READ.DESCRIPTION_COMMENTS]: {
        [COMMENT_SUBJECT.DESCRIPTION]: {},
        [COMMENT_SUBJECT.PAGE]: {},
        [COMMENT_SUBJECT.MEDIA]: { [mediaId]: { rows: [] } },
      },
    },
  );

  const file = {
    name: `${name}.webm`,
    mediaType: "video/webm",
    mediaId,
    url: `data:video/webm;base64,${base64}`,
  };

  const root = createRoot(document.body.appendChild(document.createElement("div")));

  onTestFinished(() => {
    act(() => root.unmount());
    document.body.replaceChildren();
  });
  await act(async () =>
    root.render(
      withQueryClient(
        h(MediaCommentsProvider, {
          value: { doors: { agents: undefined, me: "user-1" } },
          children: h(AttachmentViewer, { files: [file], at: 0, onAt: vi.fn(), onClose: vi.fn() }),
        }),
      ),
    ),
  );
  await settle();
  await expect.poll(() => document.querySelector(SPEED), { timeout: 10_000 }).not.toBeNull();
}

test.each(CLIPS)(
  "a $name video's viewer fills its room, comments open or closed, with the speed in reach",
  async (clip) => {
    await openClip(clip);
    const room = boxOf(".attachment-viewer-room");

    const standsInPlace = () => {
      const video = boxOf(VIDEO);
      const body = boxOf(".attachment-viewer-body");
      const speed = boxOf(SPEED);

      expect(boxOf(CARD)).toEqual(room);
      expect(video.top).toBeGreaterThanOrEqual(body.top - 1);
      expect(video.bottom).toBeLessThanOrEqual(body.bottom + 1);
      expect(video.left - body.left).toBeCloseTo(body.right - video.right, 0);
      expect(speed.width).toBeGreaterThan(0);
      expect(speed.left).toBeGreaterThanOrEqual(video.left);
      expect(speed.right).toBeLessThanOrEqual(video.right);
    };

    await expect.poll(() => boxOf(VIDEO).height).toBeGreaterThan(300);
    standsInPlace();

    await userEvent.click(page.getByRole("button", { name: "Show comments" }));
    await expect.element(page.getByRole("complementary", { name: "Comments" })).toBeVisible();
    standsInPlace();
  },
);
