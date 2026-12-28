import { cva, type VariantProps } from "class-variance-authority";
import type * as React from "react";
import { cn } from "../cn.js";
import { CODE_BLOCK_CLASS, CODE_BLOCK_CONTENT_CLASS } from "../code-face.js";
import {
  CARD_CORNER,
  CARD_ELEMENT,
  CARD_LOOK,
  CARD_PADDING,
  Card,
} from "../components/card/card.js";

function CodeBlock({ className, children, ...props }: React.ComponentProps<"figure">) {
  return (
    <Card
      {...props}
      as={CARD_ELEMENT.FIGURE}
      look={CARD_LOOK.CODE}
      corner={CARD_CORNER.CONTROL}
      padding={CARD_PADDING.FLUSH}
      className={cn(CODE_BLOCK_CLASS, className)}
      data-slot="code-block"
    >
      {children}
    </Card>
  );
}

function CodeBlockHeader({ className, ...props }: React.ComponentProps<"figcaption">) {
  return (
    <figcaption
      data-slot="code-block-header"
      className={cn(
        "ui-code-block-header flex min-w-0 items-center justify-between gap-control-gap border-b border-border bg-muted pl-list-inset text-caption text-muted-foreground",
        className,
      )}
      {...props}
    />
  );
}

function CodeBlockTitle({ className, ...props }: React.ComponentProps<"span">) {
  return (
    <span
      data-slot="code-block-title"
      className={cn("flex min-w-0 items-center", className)}
      {...props}
    />
  );
}

function CodeBlockActions({ className, ...props }: React.ComponentProps<"span">) {
  return (
    <span
      data-slot="code-block-actions"
      className={cn("ml-auto flex flex-none", className)}
      {...props}
    />
  );
}

function CodeBlockContent({
  className,
  children,
  wrap = false,
  ...props
}: React.ComponentProps<"pre"> & { wrap?: boolean | undefined }) {
  return (
    <pre
      data-slot="code-block-content"
      data-wrap={wrap || undefined}
      className={cn(
        CODE_BLOCK_CONTENT_CLASS,
        wrap && "whitespace-pre-wrap wrap-anywhere",
        className,
      )}
      {...props}
    >
      <code data-slot="code-block-code" className={cn("block", !wrap && "min-w-fit")}>
        {children}
      </code>
    </pre>
  );
}

const codeBlockLineVariants = cva("-mx-list-inset block px-list-inset", {
  variants: {
    variant: {
      context: "",
      added: "bg-code-added",
      removed: "bg-code-removed",
    },
  },
  defaultVariants: {
    variant: "context",
  },
});

function CodeBlockLine({
  className,
  variant,
  children,
  ...props
}: React.ComponentProps<"span"> & VariantProps<typeof codeBlockLineVariants>) {
  return (
    <span
      data-slot="code-block-line"
      data-variant={variant ?? "context"}
      className={cn(codeBlockLineVariants({ variant }), className)}
      {...props}
    >
      {children}
    </span>
  );
}

function CodeBlockFooter({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="code-block-footer"
      className={cn(
        "flex min-w-0 items-center justify-between gap-control-gap border-t border-border px-list-inset py-tight-gap text-caption text-muted-foreground",
        className,
      )}
      {...props}
    />
  );
}

export {
  CodeBlock,
  CodeBlockActions,
  CodeBlockContent,
  CodeBlockFooter,
  CodeBlockHeader,
  CodeBlockLine,
  CodeBlockTitle,
};
