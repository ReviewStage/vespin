export const CODE_CARD_CLASS =
  "ui-code-card m-0 flex min-w-0 flex-col rounded-code-tray border border-transparent bg-muted p-ui-2";

export const CODE_FACE_CLASS =
  "ui-code-card-face min-w-0 rounded-code-face border border-card-edge bg-card-code shadow-card-soft [--ui-color-code-ground:var(--ui-color-ground)]";

export const CODE_BODY_CLASS = `ui-code-card-body ${CODE_FACE_CLASS} m-0 overflow-x-auto overscroll-x-contain py-ui-12 font-mono text-caption leading-reading wrap-normal whitespace-pre text-code [scrollbar-width:thin] [tab-size:2] [--ui-focus-ring-offset:var(--ui-focus-ring-inset)] [&_span]:text-code-run [&>code]:[font:inherit]`;

export const CODE_LINES_CLASS = `${CODE_BODY_CLASS} px-ui-16`;
