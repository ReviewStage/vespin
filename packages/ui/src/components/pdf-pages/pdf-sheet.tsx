import type { ReactNode, Ref } from "react";
import { cssCustomProperties } from "../../css.js";

export const PDF_PAGE_RATIO = 8.5 / 11;

export function PdfColumn({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}): React.JSX.Element {
  return (
    <div
      role="document"
      aria-label={label}
      className={`ui-pdf-column min-h-0 flex-auto overflow-y-auto bg-well`}
    >
      <div className="mx-auto flex w-viewer-text flex-col gap-block-gap p-card">{children}</div>
    </div>
  );
}

export function PdfSheet({
  ratio,
  sheetRef,
  label,
  children,
}: {
  ratio: number;
  sheetRef?: Ref<HTMLElement> | undefined;
  label?: string | undefined;
  children?: ReactNode;
}): React.JSX.Element {
  return (
    <figure
      ref={sheetRef}
      aria-label={label}
      className="ui-pdf-sheet relative m-0 w-full flex-none aspect-[var(--ui-pdf-ratio)] overflow-hidden bg-surface shadow-card-lift"
      style={cssCustomProperties({ "--ui-pdf-ratio": String(ratio) })}
    >
      {children}
    </figure>
  );
}
