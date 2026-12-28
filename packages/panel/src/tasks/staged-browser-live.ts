import { LIVED_IN_ME } from "@repo/demo/people";
import {
  BROWSER_LIVE_CLIENT,
  BROWSER_LIVE_SERVER,
  BROWSER_VIEWPORT_PRESET,
  BROWSER_VIEWPORT_PRESET_SIZE,
  type BrowserLivePickedElement,
  type BrowserLiveServerMessage,
  browserLiveClientMessageSchema,
} from "@repo/features/browser-live-wire";
import { PRODUCT_NAME } from "@repo/features/product-name";
import { unparsedWire } from "@repo/wire";
import { readEither } from "@repo/wire/effect";
import { Result } from "effect";
import type { OpenBrowserLive } from "./cloud-browser-live.js";

export const STAGED_BROWSER_PAGE = {
  ADDRESS: "http://localhost:5173/sign-in",
  TITLE: `Sign in to ${PRODUCT_NAME}`,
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

const SIGN_IN_BUTTONS = ["Continue with Google", "Continue with GitHub"] as const;

const CARD = { width: 360, height: 300 } as const;

const BUTTON = { INSET: 32, TOP: 186, STEP: 48, HEIGHT: 38 } as const;

const PICKED_BOX = {
  x: PAGE.width / 2 - (CARD.width / 2 - BUTTON.INSET) * CARD_ZOOM,
  y: PAGE.height / 2 - (CARD.height / 2 - BUTTON.TOP) * CARD_ZOOM,
  width: (CARD.width - 2 * BUTTON.INSET) * CARD_ZOOM,
  height: BUTTON.HEIGHT * CARD_ZOOM,
} as const;

function pickedButton(shownWidth: number): BrowserLivePickedElement {
  const scale = shownWidth / PAGE.width;
  const [name] = SIGN_IN_BUTTONS;

  return {
    box: {
      x: PICKED_BOX.x * scale,
      y: PICKED_BOX.y * scale,
      width: PICKED_BOX.width * scale,
      height: PICKED_BOX.height * scale,
    },
    pageBox: PICKED_BOX,
    tab: "1",
    ref: "e1",
    selector: "button",
    role: "button",
    name,
    tag: "<button>",
    text: name,
    crop: "",
  };
}

const readClient = readEither(browserLiveClientMessageSchema);

function rounded(
  context: CanvasRenderingContext2D,
  box: { x: number; y: number; width: number; height: number },
  radius: number,
): void {
  context.beginPath();
  context.roundRect(box.x, box.y, box.width, box.height, radius);
}

function signInPage(shownWidth: number): string {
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

  context.translate(width / 2, height / 2);
  context.scale(CARD_ZOOM, CARD_ZOOM);
  const left = -CARD.width / 2;
  const top = -CARD.height / 2;
  rounded(context, { x: left, y: top, ...CARD }, 14);
  context.fillStyle = INK.CARD;
  context.fill();
  context.strokeStyle = INK.EDGE;
  context.lineWidth = 1;
  context.stroke();

  const middle = left + CARD.width / 2;
  rounded(context, { x: middle - 22, y: top + 32, width: 44, height: 44 }, 10);
  context.fillStyle = INK.MARK;
  context.fill();
  context.fillStyle = INK.MARK_TEXT;
  context.font = `600 20px ${font}`;
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.fillText(PRODUCT_NAME.charAt(0), middle, top + 55);

  context.fillStyle = INK.TITLE;
  context.font = `600 18px ${font}`;
  context.fillText(STAGED_BROWSER_PAGE.TITLE, middle, top + 108);
  context.fillStyle = INK.BODY;
  context.font = `400 13px ${font}`;
  context.fillText("Use the account your team invited.", middle, top + 138);

  for (const [at, words] of SIGN_IN_BUTTONS.entries()) {
    const box = {
      x: left + BUTTON.INSET,
      y: top + BUTTON.TOP + at * BUTTON.STEP,
      width: CARD.width - 2 * BUTTON.INSET,
      height: BUTTON.HEIGHT,
    };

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
  let shownWidth: number = PAGE.width;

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
        shownWidth = message.width;
        say({
          type: BROWSER_LIVE_SERVER.FRAME,
          data: signInPage(message.width),
          pageWidth: PAGE.width,
          pageHeight: PAGE.height,
        });
      }

      if (message.type === BROWSER_LIVE_CLIENT.PICK) {
        say({ type: BROWSER_LIVE_SERVER.PICKED, element: pickedButton(shownWidth) });
      }

      if (message.type === BROWSER_LIVE_CLIENT.TAKE_OVER) drive(true);

      if (message.type === BROWSER_LIVE_CLIENT.HAND_BACK) drive(false);
    },
    close: () => {
      closed = true;
    },
  };
};
