export const COMBOBOX_LIST =
  "relative isolate flex max-h-combobox-list flex-col overflow-x-hidden overflow-y-auto overscroll-contain p-menu-inset data-[height=fill]:max-h-none data-[height=fill]:min-h-0 data-[height=fill]:flex-auto";

export const COMBOBOX_ITEM =
  "group/option relative flex h-menu-row flex-none cursor-default items-center gap-icon-gap rounded-menu-row px-menu-row-inset font-sans text-body whitespace-nowrap text-foreground select-none";

export const COMBOBOX_ITEM_LEAD =
  "inline-flex flex-none items-center group-aria-disabled/option:opacity-disabled";

export const COMBOBOX_ITEM_GLYPH =
  "inline-flex size-menu-glyph flex-none items-center justify-center text-muted-foreground group-aria-disabled/option:opacity-disabled [&_:is(svg,img)]:size-menu-glyph";

export const COMBOBOX_ITEM_LABEL =
  "min-w-0 flex-initial overflow-hidden font-text group-aria-current/option:font-label group-aria-disabled/option:opacity-disabled";

export const COMBOBOX_ITEM_DETAIL =
  "block min-w-0 flex-[0_1000_auto] overflow-hidden pl-ui-12 text-caption leading-[inherit] text-muted-foreground";

export const COMBOBOX_ITEM_TALL = "h-auto min-h-menu-row py-combobox-row-block whitespace-normal";

export const COMBOBOX_ITEM_LABEL_STACKED = "flex flex-col";

export const COMBOBOX_ITEM_DETAIL_UNDER =
  "block text-caption font-sans font-text text-muted-foreground whitespace-normal";

export const COMBOBOX_ITEM_HINT =
  "inline-flex flex-none items-center gap-ui-4 pl-ui-16 text-caption leading-[inherit] text-muted-foreground";

export const COMBOBOX_ITEM_END =
  "inline-flex size-menu-glyph flex-none items-center justify-center text-muted-foreground group-aria-current/option:text-foreground group-aria-disabled/option:opacity-disabled [&_svg]:size-combobox-mark [&_svg]:text-inherit";

export const COMBOBOX_HEADING = "px-menu-row-inset pt-row-inset pb-ui-4";

export const COMBOBOX_EMPTY =
  "m-0 flex min-h-ui-40 flex-none items-center justify-center px-list-inset py-ui-4 text-center text-caption text-muted-foreground";
