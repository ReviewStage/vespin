import { OPEN_IN_APP } from "@repo/features/link-open";
import {
  BANNER_LOOK,
  Banner,
  BUTTON_SIZE,
  BUTTON_VARIANT,
  ButtonLink,
  IconButton,
  ProductMark,
  STATUS_TONE,
} from "@repo/ui";
import { GLYPH } from "@repo/ui/icons";
import { ReplayUnmask } from "@repo/ui/session-replay-marks";
import { useRouterState } from "@tanstack/react-router";
import { useLayoutEffect, useRef } from "react";
import { appPlatform } from "./app-platform.js";
import { keptFlag, keptKey, useKept } from "./use-kept.js";

const HEIGHT_PROPERTY = "--ios-app-bar-height";

const IOS_APP_BAR_DISMISSED = keptKey("vespin:ios-app-bar-dismissed", keptFlag);

export function IosAppBarForAddress({ address }: { address: string }): React.JSX.Element | null {
  const [dismissed, setDismissed] = useKept(IOS_APP_BAR_DISMISSED, false);
  const appLink = appPlatform().iosAppLink?.(address);

  if (dismissed || appLink === undefined) return null;

  return <IosAppBarStrip appLink={appLink} onDismiss={() => setDismissed(true)} />;
}

export function IosAppBar(): React.JSX.Element | null {
  const href = useRouterState({ select: (state) => state.location.href });

  return <IosAppBarForAddress address={new URL(href, window.location.origin).href} />;
}

function IosAppBarStrip({
  appLink,
  onDismiss,
}: {
  appLink: string;
  onDismiss: () => void;
}): React.JSX.Element {
  const strip = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const element = strip.current;

    if (element === null) return;
    const root = document.documentElement;
    const syncHeight = () => root.style.setProperty(HEIGHT_PROPERTY, `${element.offsetHeight}px`);
    syncHeight();
    const observer = new ResizeObserver(syncHeight);
    observer.observe(element);

    return () => {
      observer.disconnect();
      root.style.removeProperty(HEIGHT_PROPERTY);
    };
  }, []);

  return (
    <div ref={strip} className="ios-app-bar">
      <ReplayUnmask>
        <Banner
          look={BANNER_LOOK.STRIP}
          tone={STATUS_TONE.NEUTRAL}
          glyph={<ProductMark glyph />}
          actions={
            <>
              <ButtonLink
                href={appLink}
                variant={BUTTON_VARIANT.PRIMARY}
                size={BUTTON_SIZE.COMPACT}
                label={OPEN_IN_APP}
              >
                Open
              </ButtonLink>
              <IconButton
                icon={<GLYPH.CLOSE />}
                variant={BUTTON_VARIANT.QUIET}
                size={BUTTON_SIZE.COMPACT}
                label={`Dismiss ${OPEN_IN_APP}`}
                onClick={onDismiss}
              />
            </>
          }
        >
          {OPEN_IN_APP}
        </Banner>
      </ReplayUnmask>
    </div>
  );
}
