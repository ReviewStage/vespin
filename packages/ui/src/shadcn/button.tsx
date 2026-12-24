import { Predicate } from "effect";
import {
  type AnchorHTMLAttributes,
  type ComponentPropsWithRef,
  isValidElement,
  type ReactNode,
  type SyntheticEvent,
  useState,
} from "react";
import { cn } from "../cn.js";

type Variant = "primary" | "secondary" | "ghost" | "destructive";

type Size = "xs" | "sm" | "md" | "lg";

interface Look {
  variant?: Variant | undefined;
  size?: Size | undefined;
}

interface Parts {
  loading?: boolean | undefined;
  icon?: ReactNode;
  iconRight?: ReactNode;
  children?: ReactNode;
}

type ButtonProps = ComponentPropsWithRef<"button"> & Look & Parts & { after?: ReactNode };

type ButtonAnchorProps = AnchorHTMLAttributes<HTMLAnchorElement> & Look & Omit<Parts, "loading">;

function holds(node: ReactNode): boolean {
  return node !== undefined && node !== null && node !== false && node !== "";
}

function face({ variant = "primary", size = "md", icon, iconRight, children }: Look & Parts) {
  const iconOnly = !holds(children) && (holds(icon) || holds(iconRight));

  return {
    "data-variant": variant,
    "data-size": size,
    "data-icon-only": iconOnly || undefined,
  };
}

function Button({
  variant,
  size,
  loading = false,
  icon,
  iconRight,
  after,
  children,
  className,
  onClick,
  type = "button",
  ...rest
}: ButtonProps) {
  return (
    <button
      {...face({ variant, size, icon, iconRight, children })}
      type={type}
      className={cn("ui-button", className)}
      data-loading={loading || undefined}
      aria-busy={loading || undefined}
      aria-disabled={loading || undefined}
      onClick={(event) => {
        if (loading) {
          event.preventDefault();

          return;
        }

        onClick?.(event);
      }}
      {...rest}
    >
      <ButtonParts loading={loading} icon={icon} iconRight={iconRight}>
        {children}
      </ButtonParts>
      {after}
    </button>
  );
}

function ButtonAnchor({
  variant,
  size,
  icon,
  iconRight,
  children,
  className,
  ...rest
}: ButtonAnchorProps) {
  return (
    <a
      {...face({ variant, size, icon, iconRight, children })}
      className={cn("ui-button", className)}
      {...rest}
    >
      <ButtonParts icon={icon} iconRight={iconRight}>
        {children}
      </ButtonParts>
    </a>
  );
}

function ButtonParts({ loading = false, icon, iconRight, children }: Parts) {
  const labelKey = Predicate.isString(children) ? children : "label";
  const iconKey = loading && holds(icon) ? "spinner" : contentKey(icon);
  const iconRightKey = contentKey(iconRight);
  const morphs = useChanged(`${labelKey}|${iconKey}|${iconRightKey}`);

  return (
    <>
      {holds(icon) && (
        <Part
          className="ui-button-icon"
          aria-hidden="true"
          key={`icon-${iconKey}`}
          morphs={morphs}
          onErrorCapture={hideBroken}
        >
          {loading ? <ButtonSpinner /> : icon}
        </Part>
      )}
      {holds(children) && (
        <Part className="ui-button-label" key={`label-${labelKey}`} morphs={morphs}>
          {children}
        </Part>
      )}
      {holds(iconRight) && (
        <Part
          className="ui-button-icon"
          aria-hidden="true"
          key={`icon-right-${iconRightKey}`}
          morphs={morphs}
          onErrorCapture={hideBroken}
        >
          {iconRight}
        </Part>
      )}
    </>
  );
}

function Part({ morphs, ...props }: ComponentPropsWithRef<"span"> & { morphs: boolean }) {
  const [entering] = useState(morphs);

  return <span data-entering={entering || undefined} {...props} />;
}

function useChanged(content: string): boolean {
  const [seen, setSeen] = useState({ content, changed: false });

  if (seen.content !== content) setSeen({ content, changed: true });

  return seen.changed;
}

function hideBroken(event: SyntheticEvent<HTMLElement>) {
  if (event.target instanceof HTMLImageElement) event.target.style.visibility = "hidden";
}

function ButtonSpinner() {
  return (
    <svg
      className="ui-button-spinner"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      aria-hidden="true"
    >
      <circle cx="12" cy="12" r="8.5" opacity={0.2} />
      <path d="M12 3.5a8.5 8.5 0 0 1 8.5 8.5" />
    </svg>
  );
}

const ids = new WeakMap<object, number>();
let nextId = 1;

function contentKey(node: ReactNode): number {
  if (!isValidElement(node) || Predicate.isString(node.type)) return 0;
  const known = ids.get(node.type);

  if (known !== undefined) return known;
  const id = nextId++;
  ids.set(node.type, id);

  return id;
}

export { Button, ButtonAnchor, ButtonSpinner };
