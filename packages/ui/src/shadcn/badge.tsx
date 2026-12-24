import { mergeProps } from "@base-ui/react/merge-props";
import { useRender } from "@base-ui/react/use-render";
import { cva, type VariantProps } from "class-variance-authority";
import { clsx } from "clsx";

const badgeVariants = cva(
  "group/badge inline-flex h-badge min-w-0 max-w-full flex-initial items-center gap-icon-gap-compact rounded-ui-full align-middle font-body text-badge font-tag whitespace-nowrap [&_svg]:flex-none [&_svg]:size-badge-glyph [&_svg]:text-tone-ink",
  {
    variants: {
      variant: {
        neutral: "",
        working: "",
        starting: "",
        attention: "",
        complete: "",
        merged: "",
        danger: "",
      },
      face: {
        plain: "bg-badge-tint",
        filled: "bg-badge-fill inset-ring inset-ring-badge-fill-edge text-badge-fill-words",
        lit: "bg-accent-fill/10 inset-ring inset-ring-accent-fill text-accent-ink",
      },
      inset: {
        words: "px-badge-inline",
        led: "ps-badge-lead pe-badge-inline",
        count: "min-w-badge justify-center px-badge-lead",
      },
    },
    compoundVariants: [
      { face: "plain", variant: "neutral", className: "text-muted-foreground" },
      {
        face: "plain",
        variant: ["working", "starting", "attention", "complete", "merged", "danger"],
        className: "text-tone-ink",
      },
    ],
    defaultVariants: {
      variant: "neutral",
      face: "plain",
      inset: "words",
    },
  },
);

function Badge({
  className,
  variant = "neutral",
  face = "plain",
  inset = "words",
  render,
  ...props
}: useRender.ComponentProps<"span"> & VariantProps<typeof badgeVariants>) {
  return useRender({
    defaultTagName: "span",
    props: mergeProps<"span">(
      {
        className: clsx(badgeVariants({ variant, face, inset }), className),
      },
      props,
    ),
    render,
    state: {
      slot: "badge",
      variant,
    },
  });
}

export { Badge };
