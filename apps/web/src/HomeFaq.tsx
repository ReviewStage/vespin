import { InlineCode, TEXT_LINK_LOOK, TextLink } from "@repo/ui";
import { FAQ_BLOCK, FAQ_SPAN, type FaqBlock, type FaqEntry, type FaqSpan } from "./faq";
import { HOME_FAQ } from "./home-faq";
import { LandingFaq } from "./landing/landing-faq";

function Span({ span }: { span: FaqSpan }): React.JSX.Element {
  switch (span.kind) {
    case FAQ_SPAN.TEXT:
      return <>{span.text}</>;
    case FAQ_SPAN.CODE:
      return <InlineCode>{span.text}</InlineCode>;
    case FAQ_SPAN.LINK:
      return (
        <TextLink href={span.href} look={TEXT_LINK_LOOK.UNDERLINED}>
          {span.text}
        </TextLink>
      );
  }
}

function Spans({ spans }: { spans: readonly FaqSpan[] }): React.JSX.Element {
  return (
    <>
      {spans.map((span, index) => (
        <Span key={`${index}-${span.text}`} span={span} />
      ))}
    </>
  );
}

function Block({ block }: { block: FaqBlock }): React.JSX.Element {
  if (block.kind === FAQ_BLOCK.PARAGRAPH) {
    return (
      <p>
        <Spans spans={block.spans} />
      </p>
    );
  }

  return (
    <ul>
      {block.items.map((item, index) => (
        <li key={`${index}-${item[0]?.text ?? ""}`}>
          <Spans spans={item} />
        </li>
      ))}
    </ul>
  );
}

function Answer({ entry }: { entry: FaqEntry }): React.JSX.Element {
  return (
    <>
      {entry.answer.map((block, index) => (
        <Block key={`${entry.id}-${index}`} block={block} />
      ))}
    </>
  );
}

export function HomeFaq(): React.JSX.Element {
  return (
    <LandingFaq
      title="Questions, answered."
      items={HOME_FAQ.map((entry) => ({
        id: entry.id,
        question: entry.question,
        answer: <Answer entry={entry} />,
      }))}
    />
  );
}
