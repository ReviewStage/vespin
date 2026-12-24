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
  "pt-dialog-margin-top pr-dialog-margin-right pb-dialog-margin-bottom pl-dialog-margin-left";

const DIALOG_CARD =
  "box-border flex w-dialog-confirm max-h-dialog-room flex-col gap-2 p-dialog-inset text-body leading-[inherit] text-popover-foreground animate-dialog-in transition-shadow duration-(--ui-duration-hover) ease-motion-exit data-ending-style:pointer-events-none data-ending-style:animate-dialog-out";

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
      className={cn(DIALOG_ROOM, className)}
      {...props}
    />
  );
}

function DialogContent({
  className,
  children,
  viewport,
  keepMounted = false,
  ...props
}: DialogPrimitive.Popup.Props & {
  viewport?: Omit<DialogPrimitive.Viewport.Props, "children"> | undefined;
  keepMounted?: boolean | undefined;
}) {
  const { className: viewportClassName, ...room } = viewport ?? {};

  return (
    <DialogPortal keepMounted={keepMounted}>
      <DialogOverlay />
      <DialogPrimitive.Viewport
        data-slot="dialog-viewport"
        className={cn(
          DIALOG_ROOM,
          DIALOG_ROOM_MARGIN,
          "@container/ui-dialog-room box-border grid grid-cols-1 place-items-center bg-dialog-scrim animate-dialog-scrim data-ending-style:pointer-events-none data-ending-style:animate-dialog-scrim-out",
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
