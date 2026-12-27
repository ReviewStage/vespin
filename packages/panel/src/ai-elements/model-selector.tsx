import {
  firstOpen,
  LastLine,
  type MenuLastLine,
  type MenuRow,
  matchingRows,
  menuOptionGroups,
  type RowSearch,
} from "@repo/ui";
import { CommandDialog, type CommandGroup } from "@repo/ui/command";
import { type ReactNode, useState } from "react";

const NO_ROW = "";

const NO_ACTIONS = { expanded: undefined, onPress: () => undefined };

const FOOTER =
  "flex flex-wrap items-center gap-x-ui-16 gap-y-ui-8 border-t border-border px-ui-12 py-ui-8";

const CONTROL = "inline-flex items-center gap-control-gap text-body text-foreground";

interface ModelSelectorProps {
  open: boolean;
  onClose: () => void;
  label: string;
  placeholder: string;
  rows: readonly MenuRow[];
  value: string | undefined;
  search: RowSearch;
  note?: ReactNode;
  noMatch: string;
  onPick: (id: string) => void;
  children?: ReactNode;
}

export function ModelSelector({
  open,
  onClose,
  label,
  placeholder,
  rows,
  value,
  search,
  note,
  noMatch,
  onPick,
  children,
}: ModelSelectorProps): React.JSX.Element {
  const [query, setQuery] = useState("");
  const [moved, setMoved] = useState<string | undefined>(undefined);
  const [wasOpen, setWasOpen] = useState(open);

  if (wasOpen !== open) {
    setWasOpen(open);

    if (open) {
      setQuery("");
      setMoved(undefined);
    }
  }

  const matches = matchingRows(rows, query, search);
  const lit = [moved, value].find((id) => matches.some((row) => row.id === id));

  const groups: CommandGroup[] = menuOptionGroups(
    matches,
    value,
    undefined,
    false,
    query,
    search,
    true,
    NO_ACTIONS,
  ).map((group) => ({
    id: group.label ?? label,
    label: group.label,
    items: group.options.map((option) => ({
      ...option,
      words: option.words ?? option.id,
      onSelect: () => onPick(option.id),
    })),
  }));

  return (
    <CommandDialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      label={label}
      placeholder={placeholder}
      groups={note === undefined ? groups : [{ id: label, items: [], note }]}
      query={query}
      onQueryChange={(typed) => {
        const found = matchingRows(rows, typed, search);
        setQuery(typed);
        setMoved(found[firstOpen(found)]?.id);
      }}
      selected={lit ?? matches[firstOpen(matches)]?.id ?? NO_ROW}
      onSelectedChange={setMoved}
      empty={noMatch}
      controls={children}
    />
  );
}

export function ModelSelectorFooter({ children }: { children: ReactNode }): React.JSX.Element {
  return <div className={FOOTER}>{children}</div>;
}

export function ModelSelectorControl({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}): React.JSX.Element {
  return (
    <span className={CONTROL}>
      <span aria-hidden="true">{label}</span>
      {children}
    </span>
  );
}

export function ModelSelectorPayer({ line }: { line: MenuLastLine }): React.JSX.Element {
  return <LastLine line={line} unmasked />;
}
