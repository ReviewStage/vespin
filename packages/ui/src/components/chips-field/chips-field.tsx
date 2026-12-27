import {
  type ComponentPropsWithRef,
  type KeyboardEvent,
  type ReactNode,
  type Ref,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { isComposingKey } from "../../composing-key.js";
import { joinRefs } from "../../join-refs.js";
import { ReplayPrivate } from "../../session-replay-marks.js";
import type { FieldControl } from "../form-field/form-field.js";
import { TEXT_ELEMENT, TEXT_VARIANT, Text } from "../text/text.js";

export interface FieldChip {
  readonly id: string;
  readonly words: string;
  readonly mark: ReactNode;
  readonly hint?: string | undefined;
  readonly state?: string | undefined;
  readonly wrong?: boolean | undefined;
  readonly busy?: boolean | undefined;
  readonly fixed?: boolean | undefined;
}

type ChipsInputProps = Omit<
  ComponentPropsWithRef<"input">,
  | "id"
  | "ref"
  | "className"
  | "style"
  | "type"
  | "value"
  | "placeholder"
  | "disabled"
  | "onChange"
  | "onKeyDown"
>;

const NO_FLASH: readonly string[] = [];

export function ChipsField({
  chips,
  typed,
  onTyped,
  onKey,
  onRemove,
  onEdit,
  onPress,
  flash = NO_FLASH,
  onFlashed,
  message,
  said,
  field,
  label,
  placeholder,
  disabled = false,
  input: inputProps,
  ref,
}: {
  chips: readonly FieldChip[];
  typed: string;
  onTyped: (typed: string) => void;
  onKey: (event: KeyboardEvent<HTMLInputElement>) => boolean;
  onRemove: (id: string) => void;
  onEdit?: ((id: string) => void) | undefined;
  onPress?: (() => void) | undefined;
  flash?: readonly string[] | undefined;
  onFlashed?: (() => void) | undefined;
  message?: string | undefined;
  said: string;
  field?: FieldControl | undefined;
  label?: string | undefined;
  placeholder: string;
  disabled?: boolean | undefined;
  input?: ChipsInputProps | undefined;
  ref?: Ref<HTMLInputElement> | undefined;
}): React.JSX.Element {
  const autoId = useId();
  const messageId = `${autoId}-message`;
  const liveId = `${autoId}-live`;

  const [armed, setArmed] = useState(false);
  const input = useRef<HTMLInputElement | null>(null);
  const box = useRef<HTMLDivElement | null>(null);

  const invalid = field?.["aria-invalid"] === true || chips.some((chip) => chip.wrong === true);
  const drawn = () => [...(box.current?.querySelectorAll<HTMLElement>(".ui-tag__chip") ?? [])];

  useEffect(() => {
    if (flash.length === 0) return;
    box.current?.querySelector("[data-flash]")?.scrollIntoView({ block: "nearest" });
  }, [flash]);

  const edit = (chip: FieldChip) => {
    onEdit?.(chip.id);
    input.current?.focus();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (onKey(event) || isComposingKey(event)) return;
    const last = chips.at(-1);

    if (event.key === "Backspace" && typed === "" && last !== undefined && last.fixed !== true) {
      event.preventDefault();

      if (armed) onRemove(last.id);
      setArmed(!armed);

      return;
    }

    if (event.key === "ArrowLeft" && event.currentTarget.selectionStart === 0 && chips.length > 0) {
      event.preventDefault();
      drawn().at(-1)?.focus();

      return;
    }

    if (event.key === "Escape" && typed !== "") {
      event.preventDefault();
      event.stopPropagation();
      onTyped("");
    }

    setArmed(false);
  };

  const onChipKey = (event: KeyboardEvent<HTMLElement>, chip: FieldChip, index: number) => {
    const list = drawn();

    if (event.key === "ArrowLeft") {
      event.preventDefault();
      list[Math.max(0, index - 1)]?.focus();
    } else if (event.key === "ArrowRight") {
      event.preventDefault();
      (list[index + 1] ?? input.current)?.focus();
    } else if (disabled || chip.fixed === true) {
      return;
    } else if (event.key === "Backspace" || event.key === "Delete") {
      event.preventDefault();
      onRemove(chip.id);
      (list[index + 1] ?? input.current)?.focus();
    } else if (event.key === "Enter" && chip.wrong === true) {
      event.preventDefault();
      edit(chip);
    }
  };

  return (
    <ReplayPrivate>
      <div
        className="ui-tag"
        data-invalid={invalid || undefined}
        data-disabled={disabled || undefined}
      >
        {/* biome-ignore lint/a11y/noStaticElementInteractions: a press on the box's empty ground is the field's, which reads the keys itself. */}
        {/* biome-ignore lint/a11y/useKeyWithClickEvents: the field reads the keys. */}
        <div
          ref={box}
          className="ui-tag__box"
          onPointerDown={(event) => {
            if (event.target === event.currentTarget) {
              event.preventDefault();
              input.current?.focus();
            }
          }}
          onClick={(event) => {
            if (disabled) return;

            if (event.target === event.currentTarget || event.target === input.current) onPress?.();
          }}
        >
          {chips.map((chip, index) => (
            // biome-ignore lint/a11y/noStaticElementInteractions: a chip takes focus from the arrow keys and answers its own keys; its remove button is the pointer's.
            <span
              key={chip.id}
              className="ui-tag__chip"
              tabIndex={-1}
              title={chip.hint ?? chip.words}
              aria-busy={chip.busy === true || undefined}
              data-state={chip.state}
              data-wrong={chip.wrong === true || undefined}
              data-armed={(armed && index === chips.length - 1) || undefined}
              data-flash={flash.includes(chip.id) || undefined}
              onClick={() => {
                if (!disabled && chip.wrong === true) edit(chip);
              }}
              onKeyDown={(event) => onChipKey(event, chip, index)}
              onAnimationEnd={(event) => {
                if (event.animationName === "ui-tag-flash") onFlashed?.();
              }}
            >
              {chip.mark}
              <Text
                as={TEXT_ELEMENT.SPAN}
                variant={TEXT_VARIANT.INHERIT}
                truncate
                className="ui-tag__text"
              >
                {chip.words}
              </Text>
              {!disabled && chip.fixed !== true && (
                <button
                  type="button"
                  className="ui-tag__remove"
                  tabIndex={-1}
                  aria-label={`Remove ${chip.words}`}
                  onPointerDown={(event) => event.preventDefault()}
                  onClick={(event) => {
                    event.stopPropagation();
                    onRemove(chip.id);
                    input.current?.focus();
                  }}
                >
                  <svg viewBox="0 0 12 12" width="10" height="10" aria-hidden="true">
                    <path d="M3 3l6 6M9 3l-6 6" />
                  </svg>
                </button>
              )}
            </span>
          ))}
          <input
            autoCapitalize="off"
            dir="auto"
            spellCheck={false}
            {...inputProps}
            ref={joinRefs(input, ref)}
            id={field?.id}
            className="ui-tag__input"
            type="text"
            value={typed}
            placeholder={placeholder}
            disabled={disabled}
            aria-label={field === undefined ? label : undefined}
            aria-required={field?.["aria-required"]}
            aria-invalid={invalid || undefined}
            aria-describedby={[field?.["aria-describedby"], message && messageId, liveId]
              .filter(Boolean)
              .join(" ")}
            onChange={(event) => {
              setArmed(false);
              onTyped(event.target.value);
            }}
            onKeyDown={onKeyDown}
            onBlur={(event) => {
              setArmed(false);
              inputProps?.onBlur?.(event);
            }}
          />
        </div>
        {message !== undefined && (
          <div className="ui-tag__foot">
            <p className="ui-tag__message" id={messageId} aria-live="polite">
              {message}
            </p>
          </div>
        )}
        <span className="ui-tag__sr" id={liveId} role="status">
          {said}
        </span>
      </div>
    </ReplayPrivate>
  );
}
