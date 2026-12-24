import { type KeyboardEvent, type ReactNode, type Ref, useId, useRef, useState } from "react";
import { cn } from "../../cn.js";
import { REPLAY_PRIVATE } from "../../session-replay-marks.js";
import { ONE_LINE_END, OneLine } from "../one-line/one-line.js";

interface FilterOption {
  readonly id: string;
  readonly label: string;
  readonly replayMasked?: boolean | undefined;
}

export interface FilterGroup {
  readonly id: string;
  readonly label: string;
  readonly options: readonly FilterOption[];
  readonly chipPrefix?: string | undefined;
  readonly note?: ReactNode;
}

export type FilterValue = Readonly<Record<string, readonly string[]>>;

type Row =
  | { readonly key: string; readonly head: string; readonly group: FilterGroup }
  | {
      readonly key: string;
      readonly head: string;
      readonly group: FilterGroup;
      readonly option: FilterOption;
    };

function headKey(group: FilterGroup): string {
  return `g:${group.id}`;
}

function optionKey(group: FilterGroup, option: FilterOption): string {
  return `o:${group.id}:${option.id}`;
}

export function FilterMenu({
  groups,
  value,
  onChange,
  title = "Filters",
  ref,
}: {
  groups: readonly FilterGroup[];
  value: FilterValue;
  onChange: (value: FilterValue) => void;
  title?: string | undefined;
  ref?: Ref<HTMLButtonElement> | undefined;
}): React.JSX.Element {
  const uid = useId();

  const [open, setOpen] = useState<ReadonlySet<string>>(
    () => new Set(groups.slice(0, 1).map((group) => group.id)),
  );

  const [focus, setFocus] = useState<string | null>(null);
  const list = useRef<HTMLDivElement>(null);

  const pickedIn = (group: FilterGroup) => value[group.id] ?? [];

  const toggle = (group: FilterGroup, option: FilterOption) => {
    const picked = pickedIn(group);
    onChange({
      ...value,
      [group.id]: picked.includes(option.id)
        ? picked.filter((id) => id !== option.id)
        : [...picked, option.id],
    });
  };

  const toggleGroup = (id: string) =>
    setOpen((was) => {
      const next = new Set(was);

      if (!next.delete(id)) next.add(id);

      return next;
    });

  const chips = groups.flatMap((group) =>
    group.options
      .filter((option) => pickedIn(group).includes(option.id))
      .map((option) => ({
        key: optionKey(group, option),
        group,
        option,
        label: `${group.chipPrefix ?? ""}${option.label}`,
      })),
  );

  const rows: readonly Row[] = groups.flatMap((group) => {
    const head = headKey(group);

    return [
      { key: head, head, group },
      ...(open.has(group.id)
        ? group.options.map((option) => ({ key: optionKey(group, option), head, group, option }))
        : []),
    ];
  });

  const stop = rows.find((row) => row.key === focus)?.key ?? rows[0]?.key;

  const moveTo = (key: string | undefined) => {
    if (key === undefined) return;
    setFocus(key);
    list.current?.querySelector<HTMLElement>(`[data-key="${CSS.escape(key)}"]`)?.focus();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const at = rows.findIndex((row) => row.key === stop);
    const row = rows[at];

    if (row === undefined) return;

    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      moveTo((rows[at + (event.key === "ArrowDown" ? 1 : -1)] ?? row).key);
    } else if (event.key === "Home" || event.key === "End") {
      event.preventDefault();
      moveTo(rows.at(event.key === "Home" ? 0 : -1)?.key);
    } else if (event.key === "ArrowRight") {
      event.preventDefault();

      if (!open.has(row.group.id)) toggleGroup(row.group.id);
    } else if (event.key === "ArrowLeft") {
      event.preventDefault();

      if (open.has(row.group.id)) toggleGroup(row.group.id);
      moveTo(row.head);
    }
  };

  return (
    <div className="ui-filter-menu">
      <div className="ui-filter-menu__card">
        <div className="ui-filter-menu__head">
          <OneLine className="ui-filter-menu__title">{title}</OneLine>
          <button
            type="button"
            className="ui-filter-menu__clear"
            disabled={Object.values(value).every((picked) => picked.length === 0)}
            onClick={() => {
              moveTo(stop);
              onChange({});
            }}
          >
            Clear all
          </button>
        </div>

        <div className="ui-filter-menu__chips" aria-live="polite">
          {chips.map(({ key, group, option, label }) => (
            <span
              key={key}
              className={cn("ui-filter-menu__chip", option.replayMasked === true && REPLAY_PRIVATE)}
            >
              <OneLine className="ui-filter-menu__chip-label" end={ONE_LINE_END.ELLIPSIS}>
                {label}
              </OneLine>
              <button
                type="button"
                aria-label={`Remove ${label}`}
                onClick={() => {
                  moveTo(stop);
                  toggle(group, option);
                }}
              >
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M6.5 6.5l11 11M17.5 6.5l-11 11" />
                </svg>
              </button>
            </span>
          ))}
        </div>

        {/* biome-ignore lint/a11y/noStaticElementInteractions: the arrow keys move between the buttons it holds, each of which takes its own press. */}
        <div className="ui-filter-menu__groups" ref={list} onKeyDown={onKeyDown}>
          {groups.map((group, at) => {
            const isOpen = open.has(group.id);
            const count = chips.filter((chip) => chip.group === group).length;
            const head = headKey(group);

            return (
              <section
                key={group.id}
                className="ui-filter-menu__group"
                data-open={isOpen ? "" : undefined}
              >
                <button
                  type="button"
                  ref={at === 0 ? ref : undefined}
                  className="ui-filter-menu__group-head"
                  data-key={head}
                  tabIndex={stop === head ? 0 : -1}
                  aria-expanded={isOpen}
                  aria-controls={`${uid}-${at}`}
                  onFocus={() => setFocus(head)}
                  onClick={() => toggleGroup(group.id)}
                >
                  <svg className="ui-filter-menu__chevron" viewBox="0 0 24 24" aria-hidden="true">
                    <path d="M6.5 9.5 12 15l5.5-5.5" />
                  </svg>
                  <OneLine className="ui-filter-menu__group-label" end={ONE_LINE_END.ELLIPSIS}>
                    {group.label}
                  </OneLine>
                  <span className="ui-filter-menu__group-count">
                    {group.options.length.toLocaleString("en-US")}
                  </span>
                  <span className="ui-filter-menu__group-picked">
                    {count > 0 ? `${count} filter${count === 1 ? "" : "s"}` : ""}
                  </span>
                </button>
                {/* biome-ignore lint/a11y/useSemanticElements: a group of checkboxes under its own head, not a form's fieldset. */}
                <div
                  className="ui-filter-menu__panel"
                  id={`${uid}-${at}`}
                  role="group"
                  aria-label={group.label}
                  hidden={!isOpen}
                >
                  {group.options.map((option) => {
                    const key = optionKey(group, option);

                    return (
                      // biome-ignore lint/a11y/useSemanticElements: the arrow keys move between these rows, which a native checkbox would answer itself.
                      <button
                        key={option.id}
                        type="button"
                        role="checkbox"
                        aria-checked={pickedIn(group).includes(option.id)}
                        className={cn(
                          "ui-filter-menu__option",
                          option.replayMasked === true && REPLAY_PRIVATE,
                        )}
                        data-key={key}
                        tabIndex={stop === key ? 0 : -1}
                        onFocus={() => setFocus(key)}
                        onClick={() => toggle(group, option)}
                      >
                        <span className="ui-filter-menu__box" aria-hidden="true">
                          <svg viewBox="0 0 24 24" aria-hidden="true">
                            <path d="m6 12.5 4 4 8-9" />
                          </svg>
                        </span>
                        <OneLine
                          className="ui-filter-menu__option-label"
                          end={ONE_LINE_END.ELLIPSIS}
                        >
                          {option.label}
                        </OneLine>
                      </button>
                    );
                  })}
                  {group.note}
                </div>
              </section>
            );
          })}
        </div>
      </div>

      <div className="ui-filter-menu__hints" aria-hidden="true">
        <span className="ui-filter-menu__hint">
          <kbd>
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M12 5v14m0 0-5-5m5 5 5-5" />
            </svg>
          </kbd>
          <kbd>
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M12 19V5m0 0-5 5m5-5 5 5" />
            </svg>
          </kbd>
          To navigate
        </span>
        <span className="ui-filter-menu__hint">
          <kbd>
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M18 6v6.5a2 2 0 0 1-2 2H7m0 0 3.5-3.5M7 14.5 10.5 18" />
            </svg>
          </kbd>
          To select
        </span>
      </div>
    </div>
  );
}
