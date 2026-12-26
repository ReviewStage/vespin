import {
  CARD_CORNER,
  CARD_ELEMENT,
  CARD_LOOK,
  CARD_PADDING,
  Card,
  CopyButton,
  type CopyButtonProps,
} from "@repo/ui";
import { GLYPH } from "@repo/ui/icons";
import { REPLAY_PRIVATE } from "@repo/ui/session-replay-marks";
import { createContext, type ReactNode, useContext, useLayoutEffect, useRef } from "react";

interface TerminalHeld {
  readonly output: string;
  readonly isStreaming: boolean;
}

const TerminalContext = createContext<TerminalHeld>({ output: "", isStreaming: false });

export interface TerminalProps extends TerminalHeld {
  data?: Readonly<Record<`data-${string}`, string>> | undefined;
  children: ReactNode;
}

export function Terminal({ output, isStreaming, data, children }: TerminalProps): ReactNode {
  return (
    <TerminalContext value={{ output, isStreaming }}>
      <Card
        as={CARD_ELEMENT.FIGURE}
        look={CARD_LOOK.CODE}
        corner={CARD_CORNER.CONTROL}
        padding={CARD_PADDING.FLUSH}
        className="m-0 flex flex-col"
        {...data}
      >
        {children}
      </Card>
    </TerminalContext>
  );
}

export function TerminalHeader({ children }: { children: ReactNode }): ReactNode {
  return (
    <figcaption className="flex min-w-0 items-center gap-control-gap border-b border-border bg-muted pl-list-inset text-caption text-muted-foreground">
      {children}
    </figcaption>
  );
}

export function TerminalTitle({ children }: { children: ReactNode }): ReactNode {
  return (
    <span className="flex min-w-0 flex-1 items-center gap-icon-gap font-label text-foreground [&>svg]:size-icon-16 [&>svg]:flex-none">
      <GLYPH.TERMINAL />
      {children}
    </span>
  );
}

export function TerminalStatus({ children }: { children: ReactNode }): ReactNode {
  const { isStreaming } = useContext(TerminalContext);

  return isStreaming ? <span className="flex-none">{children}</span> : null;
}

export function TerminalActions({ children }: { children: ReactNode }): ReactNode {
  return <span className="flex flex-none items-center">{children}</span>;
}

export function TerminalCopyButton(
  props: Pick<CopyButtonProps, "text" | "what" | "copy">,
): ReactNode {
  return <CopyButton {...props} />;
}

export function TerminalContent(): ReactNode {
  const { output, isStreaming } = useContext(TerminalContext);
  const scroller = useRef<HTMLPreElement | null>(null);

  useLayoutEffect(() => {
    if (!isStreaming || scroller.current === null) return;
    scroller.current.scrollTop = scroller.current.scrollHeight;
  }, [output, isStreaming]);

  return (
    <pre
      ref={scroller}
      className={`${REPLAY_PRIVATE} m-0 max-h-96 overflow-y-auto px-list-inset py-row-inset font-mono text-caption leading-reading whitespace-pre-wrap wrap-anywhere text-code [tab-size:2]`}
    >
      <code className="[font:inherit]">{output}</code>
      {isStreaming ? (
        <span
          className="ml-0.5 inline-block h-[1em] w-[0.5em] bg-code align-text-bottom"
          aria-hidden="true"
        />
      ) : null}
    </pre>
  );
}
