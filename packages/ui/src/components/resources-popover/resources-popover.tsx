import { useRef } from "react";
import { cssCustomProperties } from "../../css.js";
import { GLYPH } from "../../icons/glyph-registry.js";
import { REPLAY_PRIVATE } from "../../session-replay-marks.js";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "../../shadcn/table.js";
import { SORT_DIRECTION, type SortDirection } from "../../sort-direction.js";
import { useClipped } from "../../use-clipped.js";
import { COPY_LOOK, CopyButton } from "../copy-button/copy-button.js";
import { SortHeading } from "../data-table/sort-heading.js";
import { Fact, Facts } from "../facts/facts.js";
import { NOTE_LINE_LOOK, NoteLine } from "../note-line/note-line.js";
import { PopoverIconButton } from "../popover-icon-button/popover-icon-button.js";
import { PopoverCardHead } from "../popover-panel/popover-panel.js";

export const RESOURCE_SORT = {
  NAME: "name",
  CPU: "cpu",
  MEMORY: "memory",
} as const;

export type ResourceSort = (typeof RESOURCE_SORT)[keyof typeof RESOURCE_SORT];

const SORT_WAY: Record<ResourceSort, SortDirection> = {
  [RESOURCE_SORT.NAME]: SORT_DIRECTION.ASCENDING,
  [RESOURCE_SORT.CPU]: SORT_DIRECTION.DESCENDING,
  [RESOURCE_SORT.MEMORY]: SORT_DIRECTION.DESCENDING,
};

export interface ResourceRow {
  readonly key: string;
  readonly name: string;
  readonly depth: number;
  readonly cpu: string;
  readonly memory: string;
}

export interface ResourceSection {
  readonly name: string;
  readonly cpu: string;
  readonly memory: string;
  readonly rows: readonly ResourceRow[];
}

export interface ResourceFact {
  readonly label: string;
  readonly value: string;
}

export interface ResourceHeadings {
  readonly name: string;
  readonly cpu: string;
  readonly memory: string;
}

const CARD =
  "ui-resources-card flex min-h-0 w-popover-wide flex-col focus-visible:outline-none gap-block-gap overflow-y-auto overscroll-contain p-card-inset-snug text-caption";

const CELL = "px-control-gap py-tight-gap first:ps-0 last:pe-0";

const FIGURE = `${CELL} text-end tabular-nums`;

const NAME = `${CELL} w-full max-w-0 overflow-hidden`;

const NESTED = "ui-resources-name block overflow-hidden ps-resource-nest";

function ResourceName({ name, depth }: { name: string; depth: number }): React.JSX.Element {
  const [measured, clipped] = useClipped(name);

  return (
    <span
      ref={measured}
      className={`${NESTED} ${REPLAY_PRIVATE}`}
      data-overflow={clipped ? "true" : undefined}
      style={cssCustomProperties({ "--resource-depth": depth })}
    >
      {name}
    </span>
  );
}

function Heading({
  column,
  sort,
  onSort,
  figure,
  children,
}: {
  column: ResourceSort;
  sort: ResourceSort;
  onSort: (sort: ResourceSort) => void;
  figure: boolean;
  children: string;
}): React.JSX.Element {
  const direction = column === sort ? SORT_WAY[column] : undefined;

  return (
    <TableHead className={figure ? FIGURE : NAME} aria-sort={direction}>
      <SortHeading direction={direction} onPress={() => onSort(column)}>
        {children}
      </SortHeading>
    </TableHead>
  );
}

function ResourceRows({ rows }: { rows: readonly ResourceRow[] }): React.JSX.Element[] {
  return rows.map((row) => (
    <TableRow key={row.key} className="border-0">
      <TableCell className={NAME}>
        <ResourceName name={row.name} depth={row.depth} />
      </TableCell>
      <TableCell className={FIGURE}>{row.cpu}</TableCell>
      <TableCell className={FIGURE}>{row.memory}</TableCell>
    </TableRow>
  ));
}

function ResourcesTable({
  label,
  headings,
  sort,
  onSort,
  rows,
  section,
}: {
  label: string;
  headings: ResourceHeadings;
  sort: ResourceSort;
  onSort: (sort: ResourceSort) => void;
  rows: readonly ResourceRow[];
  section: ResourceSection | undefined;
}): React.JSX.Element {
  return (
    <Table aria-label={label}>
      <TableHeader>
        <TableRow>
          <Heading column={RESOURCE_SORT.NAME} sort={sort} onSort={onSort} figure={false}>
            {headings.name}
          </Heading>
          <Heading column={RESOURCE_SORT.CPU} sort={sort} onSort={onSort} figure>
            {headings.cpu}
          </Heading>
          <Heading column={RESOURCE_SORT.MEMORY} sort={sort} onSort={onSort} figure>
            {headings.memory}
          </Heading>
        </TableRow>
      </TableHeader>
      <TableBody>
        <ResourceRows rows={rows} />
      </TableBody>
      {section === undefined ? null : (
        <TableBody className="border-t border-border">
          <TableRow className="border-0 text-muted-foreground">
            <TableHead scope="rowgroup" className={`${NAME} text-muted-foreground`}>
              {section.name}
            </TableHead>
            <TableCell className={FIGURE}>{section.cpu}</TableCell>
            <TableCell className={FIGURE}>{section.memory}</TableCell>
          </TableRow>
          <ResourceRows rows={section.rows} />
        </TableBody>
      )}
    </Table>
  );
}

export function ResourcesPopover({
  label,
  open,
  onOpenChange,
  facts,
  headings,
  sort,
  onSort,
  rows,
  section,
  empty,
  copy,
}: {
  label: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  facts: readonly ResourceFact[];
  headings: ResourceHeadings;
  sort: ResourceSort;
  onSort: (sort: ResourceSort) => void;
  rows: readonly ResourceRow[] | undefined;
  section?: ResourceSection | undefined;
  empty: string;
  copy: { text: string; what: string; run: (text: string) => Promise<void> };
}): React.JSX.Element {
  const card = useRef<HTMLDivElement>(null);

  return (
    <PopoverIconButton
      icon={<GLYPH.RAM />}
      label={label}
      title={label}
      hint={label}
      open={open}
      onOpenChange={(next) => onOpenChange(next)}
      initialFocus={card}
    >
      <div ref={card} tabIndex={-1} className={CARD}>
        <PopoverCardHead
          title={label}
          replayUnmasked
          actions={
            <CopyButton
              look={COPY_LOOK.ICON}
              text={copy.text}
              what={copy.what}
              copy={copy.run}
              disabled={rows === undefined || rows.length === 0}
            />
          }
        />

        <Facts>
          {facts.map((fact) => (
            <Fact key={fact.label} label={fact.label}>
              {fact.value}
            </Fact>
          ))}
        </Facts>

        {rows === undefined || rows.length === 0 ? (
          <NoteLine look={NOTE_LINE_LOOK.LIST}>{empty}</NoteLine>
        ) : (
          <ResourcesTable
            label={label}
            headings={headings}
            sort={sort}
            onSort={onSort}
            rows={rows}
            section={section}
          />
        )}
      </div>
    </PopoverIconButton>
  );
}
