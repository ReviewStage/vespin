import { LIVED_IN_ME } from "@repo/demo/people";
import {
  BROWSER_LIVE_CLIENT,
  BROWSER_LIVE_SERVER,
  BROWSER_VIEWPORT_PRESET,
  BROWSER_VIEWPORT_PRESET_SIZE,
  type BrowserLiveServerMessage,
  browserLiveClientMessageSchema,
} from "@repo/features/browser-live-wire";
import { PRODUCT_NAME } from "@repo/features/product-name";
import { unparsedWire } from "@repo/wire";
import { readEither } from "@repo/wire/effect";
import { Result } from "effect";
import type { OpenBrowserLive } from "./cloud-browser-live.js";

export const STAGED_BROWSER_PAGE = {
  ADDRESS: "http://localhost:3000/accept-invitation?id=inv_7Kq2mWx9&email=sam%40example.com",
  TITLE: `Join Stage on ${PRODUCT_NAME}`,
  INVITED: "sam@example.com",
} as const;

const HELD_FOR = 60_000;

const CARD_ZOOM = 1.6;

const PAGE = BROWSER_VIEWPORT_PRESET_SIZE[BROWSER_VIEWPORT_PRESET.DESKTOP];

const INK = {
  GROUND: "#f6f6f4",
  CARD: "#ffffff",
  EDGE: "#e4e4e0",
  TITLE: "#18181b",
  BODY: "#62626a",
  MARK: "#18181b",
  MARK_TEXT: "#ffffff",
} as const;

const readClient = readEither(browserLiveClientMessageSchema);

function rounded(
  context: CanvasRenderingContext2D,
  box: { x: number; y: number; width: number; height: number },
  radius: number,
): void {
  context.beginPath();
  context.roundRect(box.x, box.y, box.width, box.height, radius);
}

function invitePage(shownWidth: number): string {
  const { width, height } = PAGE;
  const scale = Math.max(1, (shownWidth * (window.devicePixelRatio || 1)) / width);
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  const context = canvas.getContext("2d");

  if (context === null) return "";
  context.scale(scale, scale);
  const font = getComputedStyle(document.body).fontFamily;
  context.fillStyle = INK.GROUND;
  context.fillRect(0, 0, width, height);

  const card = { width: 360, height: 300 };
  context.translate(width / 2, height / 2);
  context.scale(CARD_ZOOM, CARD_ZOOM);
  const left = -card.width / 2;
  const top = -card.height / 2;
  rounded(context, { x: left, y: top, ...card }, 14);
  context.fillStyle = INK.CARD;
  context.fill();
  context.strokeStyle = INK.EDGE;
  context.lineWidth = 1;
  context.stroke();

  const middle = left + card.width / 2;
  rounded(context, { x: middle - 22, y: top + 32, width: 44, height: 44 }, 10);
  context.fillStyle = INK.MARK;
  context.fill();
  context.fillStyle = INK.MARK_TEXT;
  context.font = `600 20px ${font}`;
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.fillText("S", middle, top + 55);

  context.fillStyle = INK.TITLE;
  context.font = `600 18px ${font}`;
  context.fillText("Sign in to accept your invitation", middle, top + 108);
  context.fillStyle = INK.BODY;
  context.font = `400 13px ${font}`;
  context.fillText("Use the Google or GitHub account at", middle, top + 136);
  context.fillText(`${STAGED_BROWSER_PAGE.INVITED}.`, middle, top + 154);

  const buttons = ["Continue with Google", "Continue with GitHub"];

  for (const [at, words] of buttons.entries()) {
    const box = { x: left + 32, y: top + 186 + at * 48, width: card.width - 64, height: 38 };
    rounded(context, box, 8);
    context.fillStyle = INK.CARD;
    context.fill();
    context.strokeStyle = INK.EDGE;
    context.stroke();
    context.fillStyle = INK.TITLE;
    context.font = `500 13px ${font}`;
    context.fillText(words, middle, box.y + box.height / 2);
  }

  return canvas.toDataURL("image/jpeg", 0.92).replace(/^data:image\/jpeg;base64,/, "");
}

export const openStagedBrowserLive: OpenBrowserLive = (_target, listener) => {
  let closed = false;

  const say = (message: BrowserLiveServerMessage) => {
    if (!closed) queueMicrotask(() => listener.message(JSON.stringify(message)));
  };

  const drive = (yours: boolean) =>
    say({
      type: BROWSER_LIVE_SERVER.DRIVER,
      driver: yours ? { userId: LIVED_IN_ME.userId, heldUntil: Date.now() + HELD_FOR } : null,
      yours,
    });

  say({
    type: BROWSER_LIVE_SERVER.PAGE,
    address: STAGED_BROWSER_PAGE.ADDRESS,
    title: STAGED_BROWSER_PAGE.TITLE,
    loading: false,
  });
  drive(false);

  return {
    send: (text) => {
      const read = readClient(unparsedWire(JSON.parse(text)));

      if (Result.isFailure(read)) return;
      const message = read.success;

      if (message.type === BROWSER_LIVE_CLIENT.VIEWPORT) {
        say({
          type: BROWSER_LIVE_SERVER.FRAME,
          data: invitePage(message.width),
          pageWidth: PAGE.width,
          pageHeight: PAGE.height,
        });
      }

      if (message.type === BROWSER_LIVE_CLIENT.TAKE_OVER) drive(true);

      if (message.type === BROWSER_LIVE_CLIENT.HAND_BACK) drive(false);
    },
    close: () => {
      closed = true;
    },
  };
};
