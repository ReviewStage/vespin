import {
  MessageScroller as MessageScrollerPrimitive,
  useMessageScroller,
  useMessageScrollerScrollable,
} from "@shadcn/react/message-scroller";
import type * as React from "react";
import { cn } from "../cn.js";

const MessageScrollerProvider = MessageScrollerPrimitive.Provider;

function MessageScroller({
  className,
  ...props
}: React.ComponentProps<typeof MessageScrollerPrimitive.Root>) {
  return (
    <MessageScrollerPrimitive.Root
      data-slot="message-scroller"
      className={cn("relative flex min-h-0 min-w-0 flex-1 flex-col", className)}
      {...props}
    />
  );
}

function MessageScrollerViewport({
  className,
  ...props
}: React.ComponentProps<typeof MessageScrollerPrimitive.Viewport>) {
  return (
    <MessageScrollerPrimitive.Viewport
      data-slot="message-scroller-viewport"
      className={cn(
        "box-border block-full min-h-0 min-w-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-contain data-pending-scroll:invisible",
        className,
      )}
      {...props}
    />
  );
}

function MessageScrollerContent(
  props: React.ComponentProps<typeof MessageScrollerPrimitive.Content>,
) {
  return <MessageScrollerPrimitive.Content data-slot="message-scroller-content" {...props} />;
}

function MessageScrollerItem(props: React.ComponentProps<typeof MessageScrollerPrimitive.Item>) {
  return <MessageScrollerPrimitive.Item data-slot="message-scroller-item" {...props} />;
}

function MessageScrollerButton(
  props: React.ComponentProps<typeof MessageScrollerPrimitive.Button>,
) {
  return <MessageScrollerPrimitive.Button data-slot="message-scroller-button" {...props} />;
}

export {
  MessageScroller,
  MessageScrollerButton,
  MessageScrollerContent,
  MessageScrollerItem,
  MessageScrollerProvider,
  MessageScrollerViewport,
  useMessageScroller,
  useMessageScrollerScrollable,
};
