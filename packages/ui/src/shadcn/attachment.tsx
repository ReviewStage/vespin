import { mergeProps } from "@base-ui/react/merge-props";
import { useRender } from "@base-ui/react/use-render";
import { cva, type VariantProps } from "class-variance-authority";
import type * as React from "react";
import { cn } from "../cn.js";
import { Button } from "./button.js";

export const ATTACHMENT_STATE = {
  UPLOADING: "uploading",
  ERROR: "error",
  DONE: "done",
} as const;

export type AttachmentState = (typeof ATTACHMENT_STATE)[keyof typeof ATTACHMENT_STATE];

export function Attachment({
  className,
  state = ATTACHMENT_STATE.DONE,
  render,
  ...props
}: useRender.ComponentProps<"div"> & { state?: AttachmentState }) {
  return useRender({
    defaultTagName: "div",
    props: mergeProps<"div">(
      {
        className: cn(
          "group/attachment relative m-0 flex w-fit min-w-40 max-w-attachment-max items-center gap-ui-8 rounded-ui-8 border border-border bg-surface p-ui-6 text-foreground data-[state=error]:border-danger/30",
          className,
        ),
      },
      props,
    ),
    render,
    state: { slot: "attachment", state },
  });
}

const attachmentMediaVariants = cva(
  "relative flex size-8 flex-none items-center justify-center overflow-hidden rounded-ui-6 bg-muted text-muted-foreground group-data-[state=error]/attachment:bg-danger/10 group-data-[state=error]/attachment:text-danger [&_svg]:size-icon-16",
  {
    variants: {
      variant: {
        icon: "",
        image: "[&>img]:size-full [&>img]:object-cover",
      },
    },
  },
);

export function AttachmentMedia({
  className,
  variant = "icon",
  ...props
}: React.ComponentProps<"span"> & VariantProps<typeof attachmentMediaVariants>) {
  return (
    <span
      data-slot="attachment-media"
      data-variant={variant}
      className={cn(attachmentMediaVariants({ variant }), className)}
      {...props}
    />
  );
}

export function AttachmentContent({ className, ...props }: React.ComponentProps<"span">) {
  return (
    <span
      data-slot="attachment-content"
      className={cn("block min-w-0 flex-1", className)}
      {...props}
    />
  );
}

export function AttachmentTitle({ className, ...props }: React.ComponentProps<"span">) {
  return (
    <span
      data-slot="attachment-title"
      data-end="ellipsis"
      className={cn("ui-one-line text-caption font-emphasis", className)}
      {...props}
    />
  );
}

export function AttachmentDescription({ className, ...props }: React.ComponentProps<"span">) {
  return (
    <span
      data-slot="attachment-description"
      data-end="ellipsis"
      className={cn(
        "ui-one-line text-caption text-muted-foreground group-data-[state=error]/attachment:whitespace-normal group-data-[state=error]/attachment:text-danger",
        className,
      )}
      {...props}
    />
  );
}

export function AttachmentActions({ className, ...props }: React.ComponentProps<"span">) {
  return (
    <span
      data-slot="attachment-actions"
      className={cn("relative flex flex-none items-center", className)}
      {...props}
    />
  );
}

export function AttachmentAction({ className, ...props }: React.ComponentProps<typeof Button>) {
  return (
    <Button
      data-slot="attachment-action"
      size="icon-compact"
      className={cn(
        "cursor-press border-transparent bg-transparent text-muted-foreground hover:not-disabled:bg-fill-strong hover:not-disabled:text-foreground disabled:opacity-disabled [&_svg]:size-icon-12",
        className,
      )}
      {...props}
    />
  );
}

export function AttachmentTrigger({
  className,
  render,
  ...props
}: useRender.ComponentProps<"button">) {
  return useRender({
    defaultTagName: "button",
    props: mergeProps<"button">(
      {
        type: "button",
        className: cn(
          "absolute inset-0 m-0 cursor-press rounded-held border-0 bg-transparent p-0 transition-[background-color] duration-(--ui-duration-hover) ease-motion-exit hover:bg-muted",
          className,
        ),
      },
      props,
    ),
    render,
    state: { slot: "attachment-trigger" },
  });
}
