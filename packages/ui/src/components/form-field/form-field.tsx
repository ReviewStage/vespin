import { FIELD_WORDS } from "@repo/features/words";
import { type ReactNode, useId } from "react";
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

const OPTIONAL_MARK =
  "ui-field-optional ms-ui-2 whitespace-nowrap text-caption font-text text-muted-foreground";

const REQUIRED_MARK = "ui-field-required ms-ui-2 font-text text-muted-foreground";

const SWAP =
  "grid min-w-0 grid-cols-1 *:col-start-1 *:row-start-1 *:data-[leaving=true]:hidden [&_.ui-error-line-copy]:-my-ui-4";

const HINT =
  "transition-opacity duration-(--ui-duration-quick) ease-plain data-[replaced=true]:invisible data-[replaced=true]:opacity-0";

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
  const failed = error !== undefined && said(error.words);
  const described = said(description);

  const describedBy = failed ? errorId : described ? descriptionId : undefined;

  const labeled = (
    <FieldLabel
      className={labelHidden ? VISUALLY_HIDDEN_CLASS : "ui-field-label"}
      id={labelId}
      htmlFor={controlId}
    >
      <span className="ui-field-words">{label}</span>
      {optional ? (
        <>
          {" "}
          <span className={OPTIONAL_MARK}>{FIELD_WORDS.OPTIONAL}</span>
        </>
      ) : requiredMark ? (
        <span className={REQUIRED_MARK} aria-hidden>
          *
        </span>
      ) : null}
    </FieldLabel>
  );

  return (
    <Field data-invalid={failed}>
      {count === undefined ? (
        labeled
      ) : (
        <div className="flex min-w-0 items-baseline justify-between gap-control-gap">
          {labeled}
          <LengthCounter length={count.length} limit={count.limit} />
        </div>
      )}
      {children({
        id: controlId,
        labelId,
        "aria-describedby": describedBy,
        "aria-invalid": failed ? true : undefined,
        "aria-required": optional ? undefined : true,
      })}
      <div className={described ? SWAP : "contents"}>
        {described ? (
          <FieldDescription
            id={descriptionId}
            className={HINT}
            data-replaced={failed ? "true" : undefined}
          >
            {description}
          </FieldDescription>
        ) : null}
        <ErrorLine id={errorId} error={failed ? error : undefined} />
      </div>
    </Field>
  );
}
