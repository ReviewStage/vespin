import { type ReactNode, useLayoutEffect, useRef } from "react";

const MIRRORED = [
  "fontFamily",
  "fontSize",
  "fontWeight",
  "lineHeight",
  "letterSpacing",
  "paddingTop",
  "paddingRight",
  "paddingBottom",
  "paddingLeft",
  "boxSizing",
  "width",
] as const;

export function TypingCaret({
  words,
  typing,
  children,
}: {
  words: string;
  typing: boolean;
  children: ReactNode;
}): React.JSX.Element {
  const box = useRef<HTMLDivElement>(null);
  const copy = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const field = box.current?.querySelector("textarea");
    const mirror = copy.current;

    if (!field || !mirror) return;

    const look = getComputedStyle(field);

    for (const name of MIRRORED) mirror.style[name] = look[name];

    mirror.style.top = `${String(field.offsetTop)}px`;
    mirror.style.left = `${String(field.offsetLeft)}px`;
  }, [typing, words]);

  return (
    <div ref={box} className="ui-landing-typed">
      {children}
      {typing ? (
        <div ref={copy} className="ui-landing-typed-copy" aria-hidden="true">
          <span className="ui-landing-typed-words">{words}</span>
          <span className="ui-landing-caret" />
        </div>
      ) : null}
    </div>
  );
}
