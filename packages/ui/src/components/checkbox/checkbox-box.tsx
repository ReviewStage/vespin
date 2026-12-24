import { cn } from "../../cn.js";

export function CheckboxBox({
  checked = false,
  className,
}: {
  checked?: boolean;
  className?: string | undefined;
}): React.JSX.Element {
  return (
    <span
      className={cn("ui-chk__box", className)}
      data-checked={checked || undefined}
      aria-hidden="true"
    >
      <svg aria-hidden="true" className="ui-chk__mark" viewBox="0 0 16 16" width="16" height="16">
        <path className="ui-chk__tick" d="M4 8.5 6.75 11.25 12 5" pathLength={1} />
        <path className="ui-chk__dash" d="M4.5 8h7" pathLength={1} />
      </svg>
    </span>
  );
}
