import {
  CARD_CORNER,
  CARD_ELEMENT,
  CARD_LOOK,
  CARD_PADDING,
  CARD_SHADOW,
  Card,
} from "../card/card.js";

export const FILE_TEXT_EXTENT = {
  PEEK: "peek",
  WHOLE: "whole",
  BRIEF: "brief",
} as const;

export type FileTextExtent = (typeof FILE_TEXT_EXTENT)[keyof typeof FILE_TEXT_EXTENT];

export const FILE_TEXT_FRAME = {
  OWN: "own",
  CARD_BODY: "card-body",
} as const;

export type FileTextFrame = (typeof FILE_TEXT_FRAME)[keyof typeof FILE_TEXT_FRAME];

const CARD_BODY_CLASS = "ui-file-text py-(--ui-space-10) px-(--ui-code-inset)";

const FILE_TEXT_CLASS = "ui-file-text py-row-inset px-list-inset";

export function FileText({
  text,
  label,
  extent = FILE_TEXT_EXTENT.WHOLE,
  frame = FILE_TEXT_FRAME.OWN,
}: {
  text: string;
  label: string;
  extent?: FileTextExtent;
  frame?: FileTextFrame;
}): React.JSX.Element {
  const scrolls = extent !== FILE_TEXT_EXTENT.PEEK;

  if (frame === FILE_TEXT_FRAME.CARD_BODY) {
    return (
      <section
        className={CARD_BODY_CLASS}
        data-extent={extent}
        aria-label={label}
        tabIndex={scrolls ? 0 : undefined}
      >
        <pre className="ui-file-text-words">{text}</pre>
      </section>
    );
  }

  return (
    <Card
      as={CARD_ELEMENT.SECTION}
      look={CARD_LOOK.CODE}
      corner={CARD_CORNER.CONTROL}
      padding={CARD_PADDING.NONE}
      shadow={CARD_SHADOW.NONE}
      className={FILE_TEXT_CLASS}
      data-extent={extent}
      aria-label={label}
      tabIndex={scrolls ? 0 : undefined}
    >
      <pre className="ui-file-text-words">{text}</pre>
    </Card>
  );
}
