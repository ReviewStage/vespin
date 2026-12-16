import { type ReactNode, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { CloseIcon } from "../../icons/lucide-glyphs.js";
import { ReplayUnmask } from "../../session-replay-marks.js";
import { useMotionHeld } from "../../use-motion-held.js";
import { BUTTON_SIZE, BUTTON_VARIANT, IconButton } from "../button/button.js";
import { CARD_CORNER, CARD_ELEMENT, CARD_PADDING, Card } from "../card/card.js";
import { Menu, type MenuEntry, useMenu } from "../menu/menu.js";
import { MoreButton, moreLabel } from "../more-button/more-button.js";
import { Reveal } from "../reveal/reveal.js";
import { TEXT_ELEMENT, TEXT_TONE, TEXT_VARIANT, Text } from "../text/text.js";
import { TEXT_BUTTON_TONE, TextButton } from "../text-button/text-button.js";

const TIP_CARD_COPY = {
  KICKER: "Tip",
  THING: "Tip",
  DISMISS: "Dismiss tip",
} as const;

const PAGE_LOOK = {
  HIDDEN: "hidden",
  AWAY: "away",
  LOOKED: "looked",
} as const;

type PageLook = (typeof PAGE_LOOK)[keyof typeof PAGE_LOOK];

export interface TipClip {
  readonly src: string;
  readonly poster: string;
}

export interface TipAction {
  readonly label: string;
  readonly onPress: () => void;
}

function onPageLookChange(changed: () => void): () => void {
  document.addEventListener("visibilitychange", changed);
  window.addEventListener("focus", changed);
  window.addEventListener("blur", changed);

  return () => {
    document.removeEventListener("visibilitychange", changed);
    window.removeEventListener("focus", changed);
    window.removeEventListener("blur", changed);
  };
}

function pageLook(): PageLook {
  if (document.visibilityState !== "visible") return PAGE_LOOK.HIDDEN;

  return document.hasFocus() ? PAGE_LOOK.LOOKED : PAGE_LOOK.AWAY;
}

function usePageLook(): PageLook {
  return useSyncExternalStore(onPageLookChange, pageLook, () => PAGE_LOOK.HIDDEN);
}

function TipVideo({ clip }: { clip: TipClip }): React.JSX.Element {
  const look = usePageLook();
  const video = useRef<HTMLVideoElement>(null);
  const [loadedSrc, setLoadedSrc] = useState<string | undefined>(undefined);

  if (look !== PAGE_LOOK.HIDDEN && loadedSrc !== clip.src) setLoadedSrc(clip.src);

  const src = loadedSrc === clip.src ? loadedSrc : undefined;

  useEffect(() => {
    const element = video.current;

    if (element === null || src === undefined) return;

    if (look === PAGE_LOOK.LOOKED) element.play().catch(() => undefined);
    else element.pause();
  }, [look, src]);

  return (
    <video
      ref={video}
      className="ui-tip-card-video block size-full object-cover"
      src={src}
      poster={clip.poster}
      muted
      autoPlay
      loop
      playsInline
      preload="none"
    />
  );
}

function TipClipArea({ clip }: { clip: TipClip }): React.JSX.Element {
  const held = useMotionHeld();

  return (
    <div
      className="ui-tip-card-clip w-full aspect-screenshot overflow-hidden rounded-card-thin-inner bg-muted"
      aria-hidden="true"
    >
      {held ? (
        <img
          className="ui-tip-card-poster block size-full object-cover"
          src={clip.poster}
          alt=""
          draggable={false}
        />
      ) : (
        <TipVideo clip={clip} />
      )}
    </div>
  );
}

function TipMenu({ entries }: { entries: readonly MenuEntry[] }): React.JSX.Element {
  const drop = useMenu(true);

  return (
    <>
      <MoreButton thing={TIP_CARD_COPY.THING} size={BUTTON_SIZE.COMPACT} {...drop.trigger()} />
      {drop.drawn === undefined ? null : (
        <Menu
          label={moreLabel(TIP_CARD_COPY.THING)}
          menu={drop.drawn}
          groups={[entries]}
          onClose={drop.close}
          replayUnmasked
        />
      )}
    </>
  );
}

export function TipCard({
  shown,
  title,
  line,
  clip,
  action,
  menu,
  onDismiss,
}: {
  shown: boolean;
  title: ReactNode;
  line: string;
  clip: TipClip | undefined;
  action?: TipAction | undefined;
  menu: readonly MenuEntry[];
  onDismiss: () => void;
}): React.JSX.Element {
  return (
    <Reveal shown={shown}>
      <Card
        as={CARD_ELEMENT.SECTION}
        corner={CARD_CORNER.CARD}
        padding={CARD_PADDING.THIN}
        className="ui-tip-card flex w-full min-w-0 flex-col gap-item-gap"
        aria-label={TIP_CARD_COPY.KICKER}
      >
        <div className="ui-tip-card-head flex min-w-0 items-start gap-tight-gap pt-tight-gap">
          <span className="ui-tip-card-dismiss flex h-section-leading flex-none items-center">
            <IconButton
              variant={BUTTON_VARIANT.QUIET}
              size={BUTTON_SIZE.COMPACT}
              icon={<CloseIcon />}
              label={TIP_CARD_COPY.DISMISS}
              onClick={onDismiss}
            />
          </span>
          <ReplayUnmask>
            <span className="ui-tip-card-title min-w-0 flex-1">
              <Text variant={TEXT_VARIANT.SECTION} as={TEXT_ELEMENT.SPAN}>
                {title}
              </Text>
            </span>
          </ReplayUnmask>
          {menu.length === 0 ? null : (
            <span className="ui-tip-card-more flex h-section-leading flex-none items-center">
              <TipMenu entries={menu} />
            </span>
          )}
        </div>
        {clip === undefined ? null : <TipClipArea clip={clip} />}
        <ReplayUnmask>
          <span className="ui-tip-card-words flex min-w-0 flex-col gap-tight-gap px-item-gap pb-tight-gap">
            <Text variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED} as={TEXT_ELEMENT.SPAN}>
              {line}
            </Text>
            {action === undefined ? null : (
              <span className="ui-tip-card-action">
                <TextButton tone={TEXT_BUTTON_TONE.ACCENT} onClick={() => action.onPress()}>
                  {action.label}
                </TextButton>
              </span>
            )}
          </span>
        </ReplayUnmask>
      </Card>
    </Reveal>
  );
}
