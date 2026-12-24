import { FIELD_WORDS } from "@repo/features/words";
import { type ReactNode, useId, useState } from "react";
import { cn } from "../../cn.js";
import type { ShownError } from "../../reported-failure.js";
import { said } from "../../said.js";
import { Field, FieldDescription, FieldLabel } from "../../shadcn/field.js";
import { ErrorLine } from "../error-line/error-line.js";
import { LengthCounter } from "../length-counter/length-counter.js";
import { VISUALLY_HIDDEN_CLASS } from "../visually-hidden/visually-hidden.js";

export interface FieldControl {
  readonly id: string;
  readonly labelId: string;
  readonly "aria-describedby": string | undefined;
  readonly "aria-invalid": true | undefined;
  readonly "aria-required": true | undefined;
}

const LABEL = "ui-field-label flex min-w-0 cursor-default items-baseline gap-ui-6 px-ui-2";

const OPTIONAL_MARK =
  "ui-field-optional flex-none whitespace-nowrap text-caption font-text text-soft-foreground";

const REQUIRED_MARK = "ui-field-required ms-ui-2 whitespace-nowrap font-text text-soft-foreground";

const FOOT = "flex min-h-caption-leading min-w-0 items-start gap-ui-12";

const MESSAGE =
  "*:px-ui-2 [&>[data-slot=field-error]:not(:empty,[data-leaving=true])]:animate-message-in";

const SWAP =
  "grid min-w-0 flex-1 grid-cols-1 *:col-start-1 *:row-start-1 *:data-[leaving=true]:hidden [&_.ui-error-line-copy]:-my-ui-4";

const HINT =
  "text-soft-foreground data-[replaced=true]:invisible data-[replaced=false]:animate-message-in";

const COUNT = "flex flex-none pe-ui-2 *:not-data-[full=true]:text-soft-foreground";

export function FormField({
  label,
  labelHidden = false,
  description,
  error,
  optional = false,
  requiredMark = false,
  count,
  children,
}: {
  label: ReactNode;
  labelHidden?: boolean | undefined;
  description?: ReactNode;
  optional?: boolean | undefined;
  requiredMark?: boolean | undefined;
  error?: ShownError | undefined;
  count?: { readonly length: number; readonly limit: number } | undefined;
  children: (control: FieldControl) => ReactNode;
}): React.JSX.Element {
  const id = useId();
  const controlId = `${id}control`;
  const labelId = `${id}label`;
  const descriptionId = `${id}description`;
  const errorId = `${id}error`;
  const countId = `${id}count`;
  const failed = error !== undefined && said(error.words);
  const described = said(description);

  const counted = count !== undefined;
  const footed = described || counted;
  const [swapped, setSwapped] = useState(failed);

  if (failed && !swapped) setSwapped(true);

  const describedBy = [
    failed ? errorId : described ? descriptionId : undefined,
    counted ? countId : undefined,
  ]
    .filter((part) => part !== undefined)
    .join(" ");

  return (
    <Field className="gap-ui-8" data-invalid={failed}>
      <FieldLabel
        className={labelHidden ? VISUALLY_HIDDEN_CLASS : LABEL}
        id={labelId}
        htmlFor={controlId}
      >
        <span className="ui-field-words min-w-0">
          {label}
          {requiredMark && !optional ? (
            <span className={REQUIRED_MARK} aria-hidden>
              *
            </span>
          ) : null}
        </span>
        {optional ? (
          <>
            {" "}
            <span className={OPTIONAL_MARK}>{FIELD_WORDS.OPTIONAL}</span>
          </>
        ) : null}
      </FieldLabel>
      {children({
        id: controlId,
        labelId,
        "aria-describedby": describedBy === "" ? undefined : describedBy,
        "aria-invalid": failed ? true : undefined,
        "aria-required": optional ? undefined : true,
      })}
      <div className={footed ? FOOT : "contents"}>
        <div className={cn(MESSAGE, footed ? SWAP : "contents")}>
          {described ? (
            <FieldDescription
              id={descriptionId}
              className={HINT}
              data-replaced={swapped ? failed : undefined}
            >
              {description}
            </FieldDescription>
          ) : null}
          <ErrorLine id={errorId} error={failed ? error : undefined} />
        </div>
        {counted ? (
          <span id={countId} className={COUNT}>
            <LengthCounter length={count.length} limit={count.limit} />
          </span>
        ) : null}
      </div>
    </Field>
  );
}
