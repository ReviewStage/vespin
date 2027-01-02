import { Dialog as DialogPrimitive } from "@base-ui/react/dialog";
import type { HTMLAttributes, Ref } from "react";
import { cn } from "../cn.js";
import {
  CARD_CORNER,
  CARD_LOOK,
  CARD_PADDING,
  CARD_SHADOW,
  Card,
} from "../components/card/card.js";

const DIALOG_ROOM =
  "fixed inset-x-0 top-viewport-top bottom-keyboard-inset z-dialog [-webkit-app-region:no-drag] [&[hidden]]:hidden";

const DIALOG_ROOM_MARGIN =
  "pt-[max(--spacing(6),env(safe-area-inset-top,0px))] pr-[max(--spacing(6),env(safe-area-inset-right,0px))] pb-[max(--spacing(6),env(safe-area-inset-bottom,0px)_-_var(--ui-keyboard-inset))] pl-[max(--spacing(6),env(safe-area-inset-left,0px))]";

const DIALOG_CARD =
  "box-border flex w-dialog-confirm max-h-dialog-room flex-col gap-2 p-dialog-inset text-body leading-[inherit] text-popover-foreground animate-dialog-in transition-shadow duration-(--ui-duration-hover) ease-motion-exit data-ending-style:pointer-events-none data-ending-style:animate-leave";

function DialogFrame({
  children,
  ...props
}: HTMLAttributes<HTMLElement> & { ref?: Ref<HTMLElement> | undefined }) {
  return (
    <Card
      {...props}
      look={CARD_LOOK.RAISED}
      corner={CARD_CORNER.DIALOG}
      shadow={CARD_SHADOW.DIALOG}
      padding={CARD_PADDING.NONE}
    >
      {children}
    </Card>
  );
}

function Dialog({ ...props }: DialogPrimitive.Root.Props) {
  return <DialogPrimitive.Root data-slot="dialog" {...props} />;
}

function DialogPortal({ ...props }: DialogPrimitive.Portal.Props) {
  return <DialogPrimitive.Portal data-slot="dialog-portal" {...props} />;
}

function DialogOverlay({ className, ...props }: DialogPrimitive.Backdrop.Props) {
  return (
    <DialogPrimitive.Backdrop
      data-slot="dialog-overlay"
      className={cn(
        DIALOG_ROOM,
        "backdrop-blur-sm animate-dialog-scrim data-ending-style:animate-leave",
        className,
      )}
      {...props}
    />
  );
}

function DialogContent({
  className,
  children,
  viewport,
  ...props
}: DialogPrimitive.Popup.Props & {
  viewport?: Omit<DialogPrimitive.Viewport.Props, "children"> | undefined;
}) {
  const { className: viewportClassName, ...room } = viewport ?? {};

  return (
    <DialogPortal>
      <DialogOverlay />
      <DialogPrimitive.Viewport
        data-slot="dialog-viewport"
        className={cn(
          DIALOG_ROOM,
          DIALOG_ROOM_MARGIN,
          "@container/ui-dialog-room box-border grid grid-cols-1 place-items-center bg-scrim animate-dialog-scrim data-ending-style:pointer-events-none data-ending-style:animate-leave",
          viewportClassName,
        )}
        {...room}
      >
        <DialogPrimitive.Popup
          data-slot="dialog-content"
          render={(frame) => <DialogFrame {...frame} />}
          className={cn(DIALOG_CARD, className)}
          {...props}
        >
          {children}
        </DialogPrimitive.Popup>
      </DialogPrimitive.Viewport>
    </DialogPortal>
  );
}

export { Dialog, DialogContent };
