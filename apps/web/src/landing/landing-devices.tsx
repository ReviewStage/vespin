import { cssCustomProperties } from "@repo/ui";
import { type ReactNode, useEffect, useRef, useState } from "react";

const SCREEN = {
  WINDOW: { WIDTH: 1280, HEIGHT: 800 },
  PHONE: { WIDTH: 1206, HEIGHT: 2622 },
} as const;

function useFit(width: number) {
  const ref = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);
  useEffect(() => {
    const box = ref.current;

    if (!box || typeof ResizeObserver === "undefined") return undefined;

    const watch = new ResizeObserver(([entry]) => {
      const room = entry?.contentRect.width ?? width;
      setScale(room > 0 ? room / width : 1);
    });

    watch.observe(box);

    return () => watch.disconnect();
  }, [width]);

  return { ref, style: cssCustomProperties({ "--ui-landing-fit": scale }) };
}

export function LandingWindow({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}): React.JSX.Element {
  const fit = useFit(SCREEN.WINDOW.WIDTH);

  return (
    <div className="ui-landing-window" role="img" aria-label={label}>
      <div ref={fit.ref} className="ui-landing-window-fit" style={fit.style}>
        <div className="ui-landing-window-screen" inert>
          <span className="ui-landing-window-lights" aria-hidden="true">
            <i />
            <i />
            <i />
          </span>
          {children}
        </div>
      </div>
    </div>
  );
}

export function LandingPhone({ src, alt }: { src: string; alt: string }): React.JSX.Element {
  return (
    <div className="ui-landing-phone">
      <img
        className="ui-landing-phone-screen"
        src={src}
        alt={alt}
        width={SCREEN.PHONE.WIDTH}
        height={SCREEN.PHONE.HEIGHT}
        loading="lazy"
      />
      <span className="ui-landing-phone-island" aria-hidden="true" />
    </div>
  );
}
