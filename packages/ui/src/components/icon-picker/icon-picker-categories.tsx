import { type ComponentType, type RefObject, useCallback, useEffect, useState } from "react";
import { cn } from "../../cn.js";
import { IconButton } from "../button/button.js";
import { ROVING_ORIENTATION, useRovingKeys } from "../roving-keys/roving-keys.js";
import { Tooltip } from "../tooltip/hint.js";
import { standGridStop } from "./icon-picker-frame.js";

const BAR_LABEL = "Emoji categories";

const AT_EDGE = 1;

export interface IconPickerCategory {
  readonly name: string;
  readonly glyph: ComponentType;
}

function groupInView(scroller: HTMLElement, groups: readonly (HTMLElement | null)[]): number {
  if (scroller.scrollTop <= 0) return 0;

  if (scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - AT_EDGE) {
    return groups.length - 1;
  }

  const top = scroller.getBoundingClientRect().top;

  return groups.reduce(
    (inView, group, at) =>
      group !== null && group.getBoundingClientRect().top - top <= AT_EDGE ? at : inView,
    0,
  );
}

function jumpTo(scroller: HTMLElement, group: HTMLElement): void {
  const by = group.getBoundingClientRect().top - scroller.getBoundingClientRect().top;
  const first = group.querySelector("button");

  scroller.scrollTop += by;

  if (first !== null) standGridStop(scroller, first);
}

export function IconPickerCategories({
  categories,
  groups,
  scroller,
}: {
  categories: readonly IconPickerCategory[];
  groups: RefObject<(HTMLElement | null)[]>;
  scroller: HTMLElement;
}): React.JSX.Element {
  const [inView, setInView] = useState(0);
  const roving = useRovingKeys<HTMLDivElement>({ orientation: ROVING_ORIENTATION.HORIZONTAL });

  useEffect(() => {
    let frame: number | undefined;

    const hear = () => {
      if (frame !== undefined) return;
      frame = requestAnimationFrame(() => {
        frame = undefined;
        setInView(groupInView(scroller, groups.current));
      });
    };

    hear();
    scroller.addEventListener("scroll", hear, { passive: true });

    return () => {
      scroller.removeEventListener("scroll", hear);

      if (frame !== undefined) cancelAnimationFrame(frame);
    };
  }, [scroller, groups]);

  const jump = useCallback(
    (at: number) => {
      const group = groups.current[at];

      if (group == null) return;
      jumpTo(scroller, group);
      setInView(at);
    },
    [scroller, groups],
  );

  return (
    <div
      ref={roving.ref}
      data-roving={roving["data-roving"]}
      role="toolbar"
      aria-label={BAR_LABEL}
      className="ui-icon-picker-categories flex justify-between border-b border-border px-card-inset-snug pt-control-gap"
      onKeyDown={(event) => {
        if (event.key !== "ArrowDown") {
          roving.onKeyDown(event);

          return;
        }

        event.preventDefault();
        groups.current[inView]?.querySelector("button")?.focus();
      }}
      onFocus={roving.onFocus}
    >
      {categories.map((category, at) => {
        const Glyph = category.glyph;
        const current = at === inView;

        return (
          <div key={category.name} className="ui-icon-picker-category flex flex-col items-center">
            <Tooltip label={category.name}>
              <IconButton
                icon={<Glyph />}
                label={category.name}
                roving
                aria-current={current ? "true" : undefined}
                onClick={() => jump(at)}
              />
            </Tooltip>
            <span
              className={cn(
                "ui-icon-picker-category-rule -mb-px h-icon-picker-category-rule w-full rounded-full",
                current ? "bg-foreground" : "bg-transparent",
              )}
              aria-hidden="true"
            />
          </div>
        );
      })}
    </div>
  );
}
