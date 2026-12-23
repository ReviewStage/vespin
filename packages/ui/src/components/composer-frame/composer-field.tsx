import { type ReactNode, type Ref, useCallback } from "react";
import { ReplayPrivate } from "../../session-replay-marks.js";
import { TEXT_ELEMENT, TEXT_VARIANT, Text } from "../text/text.js";

export const COMPOSER_INPUT_CLASS = "ui-composer-input";

function refuseInput(event: InputEvent): void {
  if (event.cancelable) event.preventDefault();
}

function letGoOfComposed(event: CompositionEvent): void {
  if (event.currentTarget instanceof HTMLElement) event.currentTarget.replaceChildren();
}

function ComposerStandIn({
  label,
  placeholder,
  onOpen,
}: {
  label: string;
  placeholder: string;
  onOpen: () => void;
}): React.JSX.Element {
  const refusing = useCallback((node: HTMLDivElement | null) => {
    if (node === null) return undefined;

    node.addEventListener("beforeinput", refuseInput);
    node.addEventListener("compositionend", letGoOfComposed);

    return () => {
      node.removeEventListener("beforeinput", refuseInput);
      node.removeEventListener("compositionend", letGoOfComposed);
    };
  }, []);

  return (
    // biome-ignore lint/a11y/useSemanticElements: it stands for a rich editor until it is focused, and its focus mounts the editor in its place; a native field would keep keys the editor must take.
    <div
      ref={refusing}
      className={COMPOSER_INPUT_CLASS}
      role="textbox"
      contentEditable
      suppressContentEditableWarning
      tabIndex={0}
      aria-multiline="true"
      aria-label={label}
      aria-placeholder={placeholder}
      onFocus={onOpen}
    />
  );
}

export function ComposerFieldRoom({
  ref,
  disabled = false,
  suggesting = false,
  children,
}: {
  ref?: Ref<HTMLDivElement> | undefined;
  disabled?: boolean | undefined;
  suggesting?: boolean | undefined;
  children: ReactNode;
}): React.JSX.Element {
  return (
    <div
      ref={ref}
      className="ui-composer-field"
      data-disabled={disabled ? "true" : undefined}
      data-suggesting={suggesting ? "" : undefined}
    >
      {children}
    </div>
  );
}

export function ComposerPlaceholder({ children }: { children: string }): React.JSX.Element {
  return (
    <Text
      as={TEXT_ELEMENT.SPAN}
      variant={TEXT_VARIANT.INHERIT}
      truncate
      className="ui-composer-placeholder"
      aria-hidden="true"
    >
      {children}
    </Text>
  );
}

export function ComposerSuggestion({
  id,
  children,
}: {
  id: string;
  children: string;
}): React.JSX.Element {
  return (
    <Text
      id={id}
      as={TEXT_ELEMENT.SPAN}
      variant={TEXT_VARIANT.INHERIT}
      className="ui-composer-suggestion"
      aria-hidden="true"
    >
      <ReplayPrivate>{children}</ReplayPrivate>
    </Text>
  );
}

export function ComposerInputLoading(): React.JSX.Element {
  return <div className={COMPOSER_INPUT_CLASS} aria-busy="true" />;
}

export function UnopenedComposerField({
  placeholder,
  label,
  onOpen,
}: {
  placeholder: string;
  label: string;
  onOpen: () => void;
}): React.JSX.Element {
  return (
    <ComposerFieldRoom>
      <ComposerPlaceholder>{placeholder}</ComposerPlaceholder>
      <ComposerStandIn label={label} placeholder={placeholder} onOpen={onOpen} />
    </ComposerFieldRoom>
  );
}
