import { type KeyboardEvent, type MouseEvent, type ReactNode, useRef } from "react";
import { cn } from "../../cn.js";
import {
  CircleCheckIcon,
  FolderIcon,
  ForwardIcon,
  UncheckedIcon,
} from "../../icons/lucide-glyphs.js";
import { preventFocusMove } from "../../middle-press.js";
import { Button } from "../../shadcn/button.js";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "../../shadcn/collapsible.js";
import { OneLine } from "../one-line/one-line.js";
import { rovingItem, useRovingKeys } from "../roving-keys/roving-keys.js";

const ROW =
  "w-full justify-start gap-ui-6 border-transparent bg-transparent px-ui-6 text-caption font-text text-foreground cursor-press [--ui-focus-ring-offset:var(--ui-focus-ring-inset)] hover:bg-muted pointer-coarse:h-touch [&_svg]:size-icon-16 [&_svg]:flex-none";

const DETAIL =
  "flex h-lh min-w-0 flex-1 flex-wrap justify-end overflow-hidden tabular-nums before:h-lh before:w-0 before:content-['']";

const MARKS = "flex flex-none items-center justify-end gap-ui-2 text-muted-foreground tabular-nums";

const COVERED =
  "pointer-fine:group-focus-within/file:invisible pointer-fine:group-hover/file:invisible pointer-fine:group-data-checked/file:invisible";

const ROOM =
  "pointer-fine:group-focus-within/file:min-w-ui-16 pointer-fine:group-hover/file:min-w-ui-16 pointer-fine:group-data-checked/file:min-w-ui-16 pointer-coarse:mr-ui-24";

export function FileTree({ children }: { children: ReactNode }): React.JSX.Element {
  const roving = useRovingKeys<HTMLDivElement>();

  return (
    <div {...roving} className="flex min-w-0 flex-col p-ui-6">
      {children}
    </div>
  );
}

export function FileTreeFolder({
  name,
  open,
  onOpenChange,
  children,
}: {
  name: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  children: ReactNode;
}): React.JSX.Element {
  const trigger = useRef<HTMLButtonElement>(null);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.defaultPrevented) return;

    if (event.metaKey || event.altKey || event.ctrlKey || event.shiftKey) return;
    const onTrigger = event.target === trigger.current;

    if (event.key === "ArrowRight" && onTrigger && !open) onOpenChange(true);
    else if (event.key === "ArrowLeft" && onTrigger && open) onOpenChange(false);
    else if (event.key === "ArrowLeft" && !onTrigger) trigger.current?.focus();
    else return;

    event.preventDefault();
  };

  return (
    <Collapsible open={open} onOpenChange={onOpenChange} onKeyDown={onKeyDown}>
      <CollapsibleTrigger
        ref={trigger}
        nativeButton
        render={<Button size="compact" className={ROW} />}
        {...rovingItem()}
      >
        <span className="flex flex-none items-center gap-ui-6 text-muted-foreground [&>svg:first-child]:transition-transform [&>svg:first-child]:duration-(--ui-duration-hover) group-data-panel-open/button:[&>svg:first-child]:rotate-90">
          <ForwardIcon />
          <FolderIcon />
        </span>
        <OneLine className="min-w-0">{name}</OneLine>
      </CollapsibleTrigger>
      <CollapsibleContent>
        <div className="ml-ui-16 flex min-w-0 flex-col">{children}</div>
      </CollapsibleContent>
    </Collapsible>
  );
}

export interface FileTreeCheck {
  readonly label: string;
  readonly checked: boolean;
  readonly onToggle: () => void;
}

export function FileTreeFile({
  name,
  icon,
  current,
  check,
  marks,
  detail,
  end,
  onPress,
  onKeyDown,
}: {
  name: string;
  icon: ReactNode;
  current: boolean;
  check?: FileTreeCheck | undefined;
  marks?: ReactNode;
  detail?: ReactNode;
  end?: ReactNode;
  onPress: (event: MouseEvent<HTMLButtonElement>) => void;
  onKeyDown?: ((event: KeyboardEvent<HTMLButtonElement>) => void) | undefined;
}): React.JSX.Element {
  const checked = check?.checked === true;

  return (
    <div className="group/file relative flex min-w-0" data-checked={checked || undefined}>
      <Button
        size="compact"
        className={cn(
          ROW,
          current && "bg-fill-selected hover:bg-fill-selected",
          checked && !current && "opacity-60",
        )}
        aria-current={current ? "true" : undefined}
        onClick={onPress}
        onKeyDown={onKeyDown}
        {...rovingItem()}
      >
        {icon}
        <OneLine className="min-w-0">{name}</OneLine>
        <span className={cn(DETAIL, check !== undefined && COVERED)}>{detail}</span>
        <span className={cn(MARKS, check !== undefined && COVERED, check !== undefined && ROOM)}>
          {marks}
        </span>
        {end}
      </Button>
      {check === undefined ? null : (
        <Button
          size="icon-compact"
          className="absolute inset-y-0 right-ui-20 my-auto border-transparent bg-transparent text-muted-foreground opacity-0 cursor-press group-focus-within/file:opacity-100 group-hover/file:opacity-100 group-data-checked/file:text-complete group-data-checked/file:opacity-100 pointer-coarse:h-touch pointer-coarse:w-ui-32 pointer-coarse:opacity-100 [&_svg]:size-icon-12"
          role="checkbox"
          aria-checked={checked}
          aria-label={check.label}
          tabIndex={-1}
          onMouseDown={preventFocusMove}
          onClick={check.onToggle}
        >
          {checked ? <CircleCheckIcon /> : <UncheckedIcon />}
        </Button>
      )}
    </div>
  );
}
