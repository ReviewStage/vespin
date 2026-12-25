import {
  cn,
  HeldMessageAction,
  MessageActionButton,
  type MessageActionButtonProps,
  MessageFrame,
} from "@repo/ui";
import { MARKDOWN_LOOK, Markdown, type MarkdownProps } from "@repo/ui/markdown";
import { useQuery } from "@tanstack/react-query";
import type { UIMessage } from "ai";
import { type HTMLAttributes, memo, type ReactNode } from "react";
import { markdownHtmlParserQuery } from "../markdown-html-parser.js";

export type MessageProps = Omit<HTMLAttributes<HTMLDivElement>, "onClick"> & {
  from: UIMessage["role"];
};

export function Message({ className, from, ...props }: MessageProps): ReactNode {
  return (
    <MessageFrame
      revealActionsOnTap
      className={cn(
        "transcript-message group/message relative flex w-full flex-col gap-tight-gap",
        from === "user"
          ? "is-user ml-auto max-w-bubble items-end justify-end data-editing:items-stretch"
          : "is-assistant",
        className,
      )}
      {...props}
    />
  );
}

export const RECEIVED_MESSAGE_CLASS = "is-received mr-auto max-w-bubble items-start";

export type MessageContentProps = HTMLAttributes<HTMLDivElement>;

export function MessageContent({ children, className, ...props }: MessageContentProps): ReactNode {
  return (
    <div
      className={cn(
        "message-content min-w-0 max-w-full overflow-clip [overflow-clip-margin:padding-box_calc(var(--ui-focus-ring-reach)_+_var(--conversation-content-outset,0px))] text-body leading-reading text-foreground",
        className,
      )}
      {...props}
    >
      {children}
    </div>
  );
}

export function MessageBeside({
  mark,
  children,
}: {
  mark: ReactNode;
  children: ReactNode;
}): ReactNode {
  return (
    <div className="message-beside flex min-w-0 max-w-full items-center justify-end gap-tight-gap">
      {children}
      {mark}
    </div>
  );
}

export function MessageAction(props: MessageActionButtonProps): ReactNode {
  return (
    <HeldMessageAction>
      <MessageActionButton {...props} />
    </HeldMessageAction>
  );
}

export type MessageResponseProps = Omit<MarkdownProps, "look" | "className"> & {
  line?: boolean | undefined;
};

export const MessageResponse = memo(
  ({ line = false, ...props }: MessageResponseProps): ReactNode => {
    const parsed = useQuery(markdownHtmlParserQuery).data === true;

    return (
      <Markdown
        key={String(parsed)}
        look={line ? MARKDOWN_LOOK.TRANSCRIPT_LINE : MARKDOWN_LOOK.TRANSCRIPT}
        className="transcript-markdown"
        {...props}
      />
    );
  },
);

MessageResponse.displayName = "MessageResponse";
