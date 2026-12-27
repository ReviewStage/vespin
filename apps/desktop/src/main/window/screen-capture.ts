import type { CapturedScreen, ScreenRect } from "@repo/host/contract";
import type { WebContents } from "electron";

const CARD_PIXELS_WIDE = 412;

const JPEG_QUALITY = 90;

export async function captureScreen(
  sender: WebContents,
  rect: ScreenRect,
): Promise<CapturedScreen | undefined> {
  const zoom = sender.getZoomFactor();

  const image = await sender.capturePage({
    x: Math.round(rect.x * zoom),
    y: Math.round(rect.y * zoom),
    width: Math.round(rect.width * zoom),
    height: Math.round(rect.height * zoom),
  });

  const capturedAt = Date.now();

  if (image.isEmpty()) return undefined;
  const card = image.resize({ width: CARD_PIXELS_WIDE, quality: "best" });

  return { jpeg: card.toJPEG(JPEG_QUALITY).toString("base64"), capturedAt };
}
