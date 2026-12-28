import { COMPOSER_ELEMENT, ComposerFrame, type ComposerLook, cn } from "@repo/ui";
import type { FormEventHandler, HTMLAttributes, ReactNode, Ref } from "react";

const PROMPT_INPUT_CLASS = "prompt-input flex w-full flex-col";

function pillMarks(pill: boolean, resting: boolean) {
  return { "data-pill": pill ? "" : undefined, "data-resting": resting ? "" : undefined };
}

export type PromptInputProps = Omit<
  HTMLAttributes<HTMLFormElement>,
  "onSubmit" | "className" | "children"
> & {
  onSubmit: () => void;
  className?: string | undefined;
  ref?: Ref<HTMLElement> | undefined;
  look?: ComposerLook | undefined;
  dropping?: boolean | undefined;
  pill?: boolean | undefined;
  resting?: boolean | undefined;
  children: ReactNode;
};

export function PromptInput({
  className,
  onSubmit,
  look,
  dropping = false,
  pill = false,
  resting = false,
  children,
  ...props
}: PromptInputProps): ReactNode {
  const handleSubmit: FormEventHandler<HTMLElement> = (event) => {
    event.preventDefault();
    onSubmit();
  };

  return (
    <ComposerFrame
      as={COMPOSER_ELEMENT.FORM}
      className={cn(PROMPT_INPUT_CLASS, className)}
      look={look}
      dropping={dropping}
      onSubmit={handleSubmit}
      {...pillMarks(pill, resting)}
      {...props}
    >
      {children}
    </ComposerFrame>
  );
}

export function PromptInputCard({
  pill = false,
  children,
}: {
  pill?: boolean | undefined;
  children: ReactNode;
}): ReactNode {
  return (
    <ComposerFrame className={PROMPT_INPUT_CLASS} {...pillMarks(pill, pill)}>
      {children}
    </ComposerFrame>
  );
}

export function submitPromptInput(field: Element): void {
  const form = field.closest("form");
  const submit = form?.querySelector<HTMLButtonElement>('button[type="submit"]');

  if (submit?.disabled) return;
  form?.requestSubmit();
}
