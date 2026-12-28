import type { ReactNode, Ref } from "react";
import { said } from "../../said.js";
import { TEXT_ELEMENT, TEXT_TONE, TEXT_VARIANT, Text } from "../text/text.js";

export const PAGE_HEADER_END = {
  BOX: "box",
  WORDS: "words",
} as const;

export type PageHeaderEnd = (typeof PAGE_HEADER_END)[keyof typeof PAGE_HEADER_END];

export const PAGE_HEADER_LOOK = {
  PAGE: "page",
  DIALOG: "dialog",
} as const;

export type PageHeaderLook = (typeof PAGE_HEADER_LOOK)[keyof typeof PAGE_HEADER_LOOK];

export function PageHeader({
  title,
  mark,
  titleId,
  description,
  actions,
  actionsSlot,
  end = PAGE_HEADER_END.BOX,
  look = PAGE_HEADER_LOOK.PAGE,
}: {
  title: ReactNode;
  mark?: ReactNode;
  titleId?: string | undefined;
  description?: ReactNode;
  actions?: ReactNode;
  actionsSlot?: Ref<HTMLDivElement> | undefined;
  end?: PageHeaderEnd | undefined;
  look?: PageHeaderLook | undefined;
}): React.JSX.Element {
  return (
    <header className="ui-page-header" data-end={end} data-look={look}>
      {said(mark) ? <div className="ui-page-header-mark">{mark}</div> : null}
      <div className="ui-page-header-heading">
        <Text
          variant={look === PAGE_HEADER_LOOK.DIALOG ? TEXT_VARIANT.DIALOG : TEXT_VARIANT.TITLE}
          as={TEXT_ELEMENT.H1}
          id={titleId}
        >
          {title}
        </Text>
        {said(description) ? <Text tone={TEXT_TONE.MUTED}>{description}</Text> : null}
      </div>
      {said(actions) ? <div className="ui-page-header-actions">{actions}</div> : null}
      {actionsSlot === undefined ? null : (
        <div ref={actionsSlot} className="ui-page-header-actions" data-boxed="true" />
      )}
    </header>
  );
}
