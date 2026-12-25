import {
  DRAFT_KIND,
  DRAFT_MARK,
  DRAFT_RUN,
  DRAFT_WORDS,
  type DraftCopy,
  type DraftKind,
  type DraftMark,
  type DraftRun,
  draftCopy,
  readDraft,
} from "@repo/features/draft-text";
import { type ReactNode, useMemo } from "react";
import { CODE_CARD_CLASS, CODE_SCROLL_CLASS } from "../../code-face.js";
import { DraftIcon, MailIcon } from "../../icons/lucide-glyphs.js";
import { MARK_PROVIDER, ProviderMark } from "../../marks/provider-mark.js";
import { BlockCardHeader, CODE_CARD_TITLE } from "../code-card/block-card-header.js";
import { COPY_LOOK, CopyButton } from "../copy-button/copy-button.js";
import { PROSE_CLASS } from "../prose/prose.js";

const TITLE = DRAFT_WORDS.TITLE;

const GLYPH = {
  [DRAFT_KIND.SLACK]: () => <ProviderMark provider={MARK_PROVIDER.SLACK} />,
  [DRAFT_KIND.EMAIL]: MailIcon,
  [DRAFT_KIND.DRAFT]: DraftIcon,
} as const satisfies Record<DraftKind, () => React.JSX.Element>;

const COPY_WHAT = DRAFT_WORDS.COPY_WHAT;

const MARK_ELEMENT = {
  [DRAFT_MARK.BOLD]: "strong",
  [DRAFT_MARK.ITALIC]: "em",
  [DRAFT_MARK.STRIKE]: "s",
  [DRAFT_MARK.CODE]: "code",
} as const satisfies Record<DraftMark, keyof React.JSX.IntrinsicElements>;

const SUBJECT_LABEL = DRAFT_WORDS.SUBJECT;

function Runs({
  runs,
  link,
}: {
  runs: readonly DraftRun[];
  link: (url: string, children: ReactNode) => ReactNode;
}): ReactNode {
  return runs.map((run, at) => {
    if (run.kind === DRAFT_RUN.TEXT) return <span key={at}>{run.text}</span>;
    const inner = <Runs runs={run.runs} link={link} />;

    if (run.kind === DRAFT_RUN.LINK) return <span key={at}>{link(run.url, inner)}</span>;
    const Mark = MARK_ELEMENT[run.mark];

    return <Mark key={at}>{inner}</Mark>;
  });
}

export function DraftCard({
  kind,
  text,
  link,
  copy,
  copyText,
}: {
  kind: DraftKind;
  text: string;
  link: (url: string, children: ReactNode) => ReactNode;
  copy: (rich: DraftCopy) => Promise<void>;
  copyText: (text: string) => Promise<void>;
}): React.JSX.Element {
  const draft = useMemo(() => readDraft(kind, text), [kind, text]);
  const rich = useMemo(() => draftCopy(draft), [draft]);
  const Glyph = GLYPH[kind];

  return (
    <figure className={`ui-draft-card ${CODE_CARD_CLASS}`} data-draft={kind}>
      <BlockCardHeader
        glyph={<Glyph />}
        title={TITLE[kind]}
        titleIs={CODE_CARD_TITLE.WORDS}
        actions={
          <CopyButton
            text={rich.text}
            what={COPY_WHAT.BODY}
            look={COPY_LOOK.CODE}
            copy={() => copy(rich)}
          />
        }
      />
      <div className={CODE_SCROLL_CLASS}>
        {draft.subject === undefined ? null : (
          <div className="ui-draft-card-subject flex min-h-control min-w-0 items-center gap-control-gap border-b border-border pr-ui-6 pl-(--ui-code-inset)">
            <span className="ui-draft-card-subject-label flex-none text-muted-foreground">
              {SUBJECT_LABEL}
            </span>
            <span className="ui-draft-card-subject-words min-w-0 flex-1 font-label wrap-break-word">
              {draft.subject}
            </span>
            <span className="flex flex-none">
              <CopyButton
                text={draft.subject}
                what={COPY_WHAT.SUBJECT}
                look={COPY_LOOK.CODE}
                copy={copyText}
              />
            </span>
          </div>
        )}
        <div
          className={`ui-draft-card-body ${PROSE_CLASS} px-(--ui-code-inset) py-(--ui-space-10) text-foreground whitespace-pre-wrap wrap-break-word`}
        >
          <Runs runs={draft.runs} link={link} />
        </div>
      </div>
    </figure>
  );
}
