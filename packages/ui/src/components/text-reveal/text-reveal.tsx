import { useEffect, useRef, useState } from "react";
import { VisuallyHidden } from "../visually-hidden/visually-hidden.js";

export interface TextRevealProps {
  text: string;
  as?: "p" | "h1" | "h2" | "h3" | "span";
  once?: boolean;
  className?: string;
}

export function TextReveal({
  text,
  as: Tag = "p",
  once = true,
  className,
}: TextRevealProps): React.JSX.Element {
  const ref = useRef<HTMLElement>(null);
  const [shown, setShown] = useState(false);

  useEffect(() => {
    const el = ref.current;

    if (!el || typeof IntersectionObserver === "undefined") {
      setShown(true);

      return undefined;
    }

    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (e.isIntersecting) {
            setShown(true);

            if (once) io.disconnect();
          } else if (!once) {
            setShown(false);
          }
        }
      },
      { threshold: 0 },
    );

    io.observe(el);

    return () => io.disconnect();
  }, [once]);

  const parts = text.split(/(\s+)/u).map((part, k) => {
    if (part === "") return null;

    if (/^\s+$/u.test(part)) return part;

    return (
      <span key={k} className="ui-trv__p">
        {part}
      </span>
    );
  });

  return (
    <Tag
      ref={(el: HTMLElement | null) => {
        ref.current = el;
      }}
      className={["ui-trv", className].filter(Boolean).join(" ")}
      data-shown={shown ? "" : undefined}
    >
      <VisuallyHidden>{text}</VisuallyHidden>
      <span aria-hidden="true">{parts}</span>
    </Tag>
  );
}
