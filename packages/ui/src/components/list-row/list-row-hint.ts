import type {
  ComponentType,
  FocusEventHandler,
  PointerEventHandler,
  ReactElement,
  RefObject,
} from "react";

interface ListRowHintProps {
  "aria-describedby"?: string | undefined;
  "aria-keyshortcuts"?: string | undefined;
  onPointerEnter?: PointerEventHandler<HTMLElement> | undefined;
  onPointerLeave?: PointerEventHandler<HTMLElement> | undefined;
  onPointerDown?: PointerEventHandler<HTMLElement> | undefined;
  onFocus?: FocusEventHandler<HTMLElement> | undefined;
  onBlur?: FocusEventHandler<HTMLElement> | undefined;
}

export type ListRowIntent = Pick<
  ListRowHintProps,
  "onPointerEnter" | "onPointerLeave" | "onFocus" | "onBlur"
>;

export type ListRowHint = ComponentType<{
  label: string | undefined;
  row: RefObject<HTMLElement | null>;
  children: ReactElement<ListRowHintProps>;
}>;
