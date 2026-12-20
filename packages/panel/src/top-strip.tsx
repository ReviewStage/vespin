import { type ReactNode, useLayoutEffect, useRef } from "react";

const HEIGHT_PROPERTY = "--top-strip-height";

export function TopStrip({ children }: { children: ReactNode }): React.JSX.Element {
  const strip = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const element = strip.current;

    if (element === null) return;
    const root = document.documentElement;

    const observer = new ResizeObserver(() => {
      root.style.setProperty(HEIGHT_PROPERTY, `${element.offsetHeight}px`);
    });

    observer.observe(element);

    return () => {
      observer.disconnect();
      root.style.removeProperty(HEIGHT_PROPERTY);
    };
  }, []);

  return (
    <div ref={strip} className="top-strip">
      {children}
    </div>
  );
}
