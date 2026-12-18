import { CALL_CARD_SURFACE, CallCard } from "@repo/ui";
import { ReplayMask } from "@repo/ui/session-replay-marks";
import { type ReactNode, useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { appPlatform } from "../app-platform.js";
import type { CallCardOf } from "./call-card-of.js";

interface DocumentPictureInPicture {
  requestWindow(options?: { readonly width?: number; readonly height?: number }): Promise<Window>;
}

declare global {
  interface Window {
    readonly documentPictureInPicture?: DocumentPictureInPicture;
  }
}

const POP_OUT_SIZE = { width: 288, height: 112 } as const;

const POP_OUT_ROOT = "flex h-dvh items-center justify-center";

const SHEETS = 'link[rel="stylesheet"], style';

function wearLookOf(from: Document, into: Document): () => void {
  for (const sheet of from.querySelectorAll(SHEETS)) into.head.append(sheet.cloneNode(true));

  const wear = () => {
    for (const { name, value } of from.documentElement.attributes) {
      into.documentElement.setAttribute(name, value);
    }
  };

  wear();
  const worn = new MutationObserver(wear);
  worn.observe(from.documentElement, { attributes: true });

  return () => worn.disconnect();
}

export function canPopOutCall(): boolean {
  return appPlatform().browserTab === true && window.documentPictureInPicture !== undefined;
}

export interface CallPopOut {
  readonly popOut: () => void;
  readonly popped: Window | undefined;
}

export function useCallPopOut(live: boolean): CallPopOut {
  const [popped, setPopped] = useState<Window | undefined>(undefined);

  const popOut = useCallback(() => {
    const door = window.documentPictureInPicture;

    if (door === undefined) return;
    door
      .requestWindow(POP_OUT_SIZE)
      .then((opened) => {
        const unwear = wearLookOf(document, opened.document);
        opened.addEventListener("pagehide", () => {
          unwear();
          setPopped((held) => (held === opened ? undefined : held));
        });
        setPopped(opened);
      })
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    if (!live) popped?.close();
  }, [live, popped]);

  useEffect(() => () => popped?.close(), [popped]);

  return { popOut, popped };
}

export function CallPopOutCard({
  popped,
  card,
}: {
  popped: Window | undefined;
  card: CallCardOf | undefined;
}): ReactNode {
  if (popped === undefined || card === undefined) return null;

  return createPortal(
    <div className={POP_OUT_ROOT}>
      <ReplayMask>
        <CallCard {...card} surface={CALL_CARD_SURFACE.WINDOW} />
      </ReplayMask>
    </div>,
    popped.document.body,
  );
}
