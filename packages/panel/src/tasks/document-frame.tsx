import { SCROLL_GUTTER, ScrollArea } from "@repo/ui";
import type { ReactNode } from "react";

const DOCUMENT_BODY_CLASS = "description-document-body";

export function documentScrollerOf(element: Element): HTMLElement | undefined {
  const body = element.closest(`.${DOCUMENT_BODY_CLASS}`);

  return body?.parentElement ?? undefined;
}

export function DocumentScroll({
  ref,
  outlined,
  commented,
  children,
}: {
  ref?: React.Ref<HTMLDivElement> | undefined;
  outlined?: boolean | undefined;
  commented?: boolean | undefined;
  children: ReactNode;
}): React.JSX.Element {
  return (
    <ScrollArea ref={ref} gutter={SCROLL_GUTTER.STABLE}>
      <div
        data-outlined={outlined === true ? "" : undefined}
        data-commented={commented === true ? "" : undefined}
        className={`${DOCUMENT_BODY_CLASS} py-list-inset px-ui-2 select-text [--accent:var(--voice-app)]`}
      >
        {children}
      </div>
    </ScrollArea>
  );
}
