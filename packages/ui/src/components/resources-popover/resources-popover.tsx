import { useRef } from "react";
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
import { COPY_LOOK, CopyButton } from "../copy-button/copy-button.js";
import { NOTE_LINE_LOOK, NoteLine } from "../note-line/note-line.js";
import { ClippedLine, ONE_LINE_ELEMENT, ONE_LINE_END } from "../one-line/clipped-line.js";
import { PopoverIconButton } from "../popover-icon-button/popover-icon-button.js";
import { PopoverCardHead } from "../popover-panel/popover-panel.js";
import { VisuallyHidden } from "../visually-hidden/visually-hidden.js";

export interface ResourceRow {
  readonly key: string;
  readonly name: string;
  readonly cpu: string;
  readonly memory: string;
}

export interface ResourceGroup {
  readonly name: string;
  readonly cpu: string;
  readonly memory: string;
  readonly rows: readonly ResourceRow[];
}

export interface ResourceHeadings {
  readonly name: string;
  readonly cpu: string;
  readonly memory: string;
}

const CARD =
  "ui-resources-card flex min-h-0 w-popover-regular flex-col focus-visible:outline-none gap-block-gap overflow-y-auto overscroll-contain p-card-inset-snug text-caption";

const CELL = "px-0 pt-ui-6 pb-0 align-baseline text-inherit";

const NAME = `${CELL} w-full max-w-0`;

const FIGURE = `${CELL} ps-ui-20 text-end tabular-nums`;

const GROUP =
  "not-first-of-type:border-t not-first-of-type:border-border not-first-of-type:[&>tr:first-child>*]:pt-ui-12 not-last:[&>tr:last-child>*]:pb-ui-12";

function ResourceGroupRows({ group }: { group: ResourceGroup }): React.JSX.Element {
  return (
    <TableBody className={GROUP}>
      <TableRow className="border-0 text-section font-section">
        <TableHead scope="rowgroup" className={NAME}>
          {group.name}
        </TableHead>
        <TableCell className={FIGURE}>{group.cpu}</TableCell>
        <TableCell className={FIGURE}>{group.memory}</TableCell>
      </TableRow>
      {group.rows.map((row) => (
        <TableRow key={row.key} className="border-0 text-caption text-muted-foreground">
          <TableCell className={NAME}>
            <ClippedLine
              className={`${REPLAY_PRIVATE} block`}
              as={ONE_LINE_ELEMENT.SPAN}
              end={ONE_LINE_END.FADE}
            >
              {row.name}
            </ClippedLine>
          </TableCell>
          <TableCell className={FIGURE}>{row.cpu}</TableCell>
          <TableCell className={FIGURE}>{row.memory}</TableCell>
        </TableRow>
      ))}
    </TableBody>
  );
}

export function ResourcesPopover({
  label,
  open,
  onOpenChange,
  headings,
  groups,
  empty,
  copy,
}: {
  label: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  headings: ResourceHeadings;
  groups: readonly ResourceGroup[];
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
              disabled={groups.length === 0}
            />
          }
        />

        {groups.length === 0 ? (
          <NoteLine look={NOTE_LINE_LOOK.LIST}>{empty}</NoteLine>
        ) : (
          <Table aria-label={label}>
            <TableHeader className="[&_tr]:border-0">
              <TableRow className="text-caption text-soft-foreground">
                <TableHead className={`${NAME} pt-0`}>
                  <VisuallyHidden>{headings.name}</VisuallyHidden>
                </TableHead>
                <TableHead className={`${FIGURE} pt-0`}>{headings.cpu}</TableHead>
                <TableHead className={`${FIGURE} pt-0`}>{headings.memory}</TableHead>
              </TableRow>
            </TableHeader>
            {groups.map((group) => (
              <ResourceGroupRows key={group.name} group={group} />
            ))}
          </Table>
        )}
      </div>
    </PopoverIconButton>
  );
}
