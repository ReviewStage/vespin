import { Button as ButtonPrimitive } from "@base-ui/react/button";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "../cn.js";

const buttonVariants = cva(
  "group/button relative flex-none items-center justify-center max-w-full m-0 border border-solid border-button-edge font-ui no-underline whitespace-nowrap transition-[--ui-button-fill,background-color,color,filter,opacity] duration-(--ui-duration-hover) ease-motion-exit",
  {
    variants: {
      size: {
        control: "inline-flex h-control rounded-control text-label font-label",
        compact: "inline-flex h-6 px-2 rounded-control text-tag font-tag",
        prominent:
          "inline-flex h-button-prominent px-button-prominent-inset rounded-ui-8 text-label font-label",
        gate: "flex w-full h-provider-gate pointer-coarse:h-provider-gate-touch px-ui-16 rounded-control text-label font-label",
        icon: "inline-flex size-control p-0 rounded-control text-label font-label",
        "icon-prominent":
          "inline-flex size-button-prominent p-0 rounded-ui-8 text-label font-label",
        "icon-compact": "inline-flex size-6 p-0 rounded-ui-6 text-label font-label",
        "icon-message": "inline-flex size-message-action p-0 rounded-ui-8 text-label font-label",
        "icon-large": "inline-flex size-control-large p-0 rounded-control text-label font-label",
        "icon-picker":
          "inline-flex w-full aspect-square p-0 rounded-control text-icon-picker font-label",
        row: "flex w-full justify-start h-menu-row px-2 rounded-menu-row text-body font-text",
      },
      corners: {
        square: "",
        round: "",
      },
    },
    compoundVariants: [
      {
        corners: "round",
        size: "control",
        class: "rounded-ui-full px-[calc(var(--ui-control-height)/2)]",
      },
      { corners: "round", size: "compact", class: "rounded-ui-full" },
      { corners: "round", size: "prominent", class: "rounded-ui-full" },
      { corners: "round", size: "icon", class: "rounded-ui-full" },
      { corners: "round", size: "icon-large", class: "rounded-ui-full" },
      { corners: "round", size: "icon-prominent", class: "rounded-ui-full" },
    ],
    defaultVariants: {
      size: "control",
      corners: "square",
    },
  },
);

function Button({
  className,
  size = "control",
  corners = "square",
  ...props
}: ButtonPrimitive.Props & VariantProps<typeof buttonVariants>) {
  return (
    <ButtonPrimitive
      data-slot="button"
      className={cn(buttonVariants({ size, corners, className }))}
      {...props}
    />
  );
}

export { Button, buttonVariants };
