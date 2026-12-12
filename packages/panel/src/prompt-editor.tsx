import {
  COMPOSER_LOOK,
  ComposerFrame,
  cssCustomProperties,
  type FieldControl,
  TEXT_TONE,
  TEXT_VARIANT,
  Text,
  TextArea,
} from "@repo/ui";
import { markdownClass } from "@repo/ui/markdown-class";
import { ReplayMask } from "@repo/ui/session-replay-marks";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { type RefObject, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useSideBundles } from "./bundle-loader.js";
import { heldColoring } from "./code-coloring.js";
import type {
  DescriptionEditorModule,
  EditorAria,
  EditorCodeBlock,
  EditorDrawing,
  PromptEditorProps as MountedPromptEditorProps,
  PromptEditorHandle,
} from "./description-editor/contract.js";
import { EditorCodeHeader } from "./tasks/code-fence-heading.js";

const COUNTER_THRESHOLD = 0.8;

const DEFAULT_ROWS = 4;

const COUNTER_FORMAT = new Intl.NumberFormat("en-US");

export interface PromptEditorProps {
  readonly value: string;
  readonly onChange: (value: string) => void;
  readonly onBlur?: (() => void) | undefined;
  readonly onSave?: (() => void) | undefined;
  readonly onPasteText?: ((words: string) => boolean) | undefined;
  readonly field?: FieldControl | undefined;
  readonly label?: string | undefined;
  readonly describedBy?: string | undefined;
  readonly invalid?: boolean | undefined;
  readonly readOnly?: boolean | undefined;
  readonly disabled?: boolean | undefined;
  readonly placeholder?: string | undefined;
  readonly maxLength?: number | undefined;
  readonly rows?: number | undefined;
}

interface DrawnCodeHeader {
  readonly element: HTMLElement;
  readonly block: EditorCodeBlock;
  readonly key: number;
}

function useCodeHeaders() {
  const [drawn, setDrawn] = useState<readonly DrawnCodeHeader[]>([]);
  const counted = useRef(0);

  const keep = (element: HTMLElement, block: EditorCodeBlock): EditorDrawing<EditorCodeBlock> => {
    counted.current += 1;
    const key = counted.current;
    setDrawn((was) => [...was, { element, block, key }]);

    return {
      redraw: (next) =>
        setDrawn((was) => was.map((each) => (each.key === key ? { ...each, block: next } : each))),
      undraw: () => setDrawn((was) => was.filter((each) => each.key !== key)),
    };
  };

  return { drawn, keep };
}

function MountedPrompt({
  module,
  props,
  handle,
}: {
  module: DescriptionEditorModule;
  props: MountedPromptEditorProps;
  handle: RefObject<PromptEditorHandle | undefined>;
}): React.JSX.Element {
  const host = useRef<HTMLDivElement>(null);
  const latest = useRef(props);
  latest.current = props;

  useLayoutEffect(() => {
    if (host.current === null) return;

    const mounted = module.mountPrompt(host.current, {
      ...latest.current,
      onDraft: (markdown) => latest.current.onDraft(markdown),
      onBlur: () => latest.current.onBlur?.(),
      onSave: latest.current.onSave === undefined ? undefined : () => latest.current.onSave?.(),
      onPasteText: (words) => latest.current.onPasteText?.(words) ?? false,
    });

    handle.current = mounted;

    return () => {
      handle.current = undefined;
      mounted.destroy();
    };
  }, [module, handle]);

  return <div ref={host} className="prompt-editor-host" />;
}

export function PromptEditor({
  value,
  onChange,
  onBlur,
  onSave,
  onPasteText,
  field,
  label,
  describedBy,
  invalid,
  readOnly = false,
  disabled = false,
  placeholder,
  maxLength,
  rows = DEFAULT_ROWS,
}: PromptEditorProps): React.JSX.Element {
  const module = useQuery(useSideBundles().descriptionEditor);
  const queryClient = useQueryClient();
  const handle = useRef<PromptEditorHandle | undefined>(undefined);
  const codeHeaders = useCodeHeaders();
  const editable = !readOnly && !disabled;
  const isInvalid = invalid ?? field?.["aria-invalid"] === true;

  const aria: EditorAria = {
    "aria-labelledby": field?.labelId,
    "aria-describedby": describedBy ?? field?.["aria-describedby"],
    "aria-invalid": isInvalid ? "true" : undefined,
    "aria-required": field?.["aria-required"] === true ? "true" : undefined,
    "aria-readonly": readOnly ? "true" : undefined,
    "aria-disabled": disabled ? "true" : undefined,
  };

  useEffect(() => {
    handle.current?.replace(value);
  }, [value]);

  useEffect(() => {
    handle.current?.setEditable(editable);
  }, [editable]);

  useLayoutEffect(() => {
    handle.current?.setAria(aria);
  });

  if (!module.isSuccess) {
    const naming =
      field !== undefined
        ? { field }
        : { label: label ?? "", describedBy, invalid: isInvalid || undefined };

    return (
      <ReplayMask>
        <TextArea
          {...naming}
          value={value}
          onChange={onChange}
          onBlur={onBlur}
          readOnly={readOnly}
          disabled={disabled}
          placeholder={placeholder}
          maxLength={maxLength}
          rows={rows}
          grow
        />
      </ReplayMask>
    );
  }

  const showCounter =
    maxLength !== undefined && value.length >= Math.floor(maxLength * COUNTER_THRESHOLD);

  const counterTone =
    maxLength !== undefined && value.length >= maxLength ? TEXT_TONE.DANGER : TEXT_TONE.MUTED;

  const mountedProps: MountedPromptEditorProps = {
    markdown: value,
    id: field?.id,
    label: field === undefined ? label : undefined,
    placeholder,
    className: markdownClass("text-body-size leading-reading text-foreground"),
    editable,
    aria,
    maxLength,
    onDraft: onChange,
    onBlur,
    onSave,
    onPasteText,
    drawCodeHeader: codeHeaders.keep,
    colorCode: (language, code) => heldColoring(queryClient, language, code),
  };

  return (
    <ReplayMask>
      <ComposerFrame
        look={COMPOSER_LOOK.INPUT}
        invalid={isInvalid}
        className="prompt-editor-frame"
        data-disabled={disabled ? "true" : undefined}
        data-readonly={readOnly ? "true" : undefined}
        style={cssCustomProperties({ "--prompt-editor-rows": rows })}
      >
        <MountedPrompt module={module.data} props={mountedProps} handle={handle} />
        {showCounter && maxLength !== undefined ? (
          <div className="prompt-editor-foot">
            <Text variant={TEXT_VARIANT.CAPTION} tone={counterTone}>
              {`${COUNTER_FORMAT.format(value.length)} / ${COUNTER_FORMAT.format(maxLength)}`}
            </Text>
          </div>
        ) : null}
        {codeHeaders.drawn.map((each) =>
          createPortal(<EditorCodeHeader block={each.block} />, each.element, each.key),
        )}
      </ComposerFrame>
    </ReplayMask>
  );
}
