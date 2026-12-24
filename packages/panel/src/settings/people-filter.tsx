import {
  BUTTON_VARIANT,
  Button,
  CHIP_LOOK,
  Chip,
  ChipName,
  CornerDot,
  GAP,
  IconButton,
  Inline,
  Tooltip,
  useMenu,
} from "@repo/ui";
import { ACTOR_KIND, type Actor, actorName } from "@repo/ui/actor-model";
import { GLYPH, ListFilterIcon } from "@repo/ui/icons";
import { ReplayWords } from "@repo/ui/session-replay-marks";
import type { ReactNode } from "react";
import { ACTOR_SIZE, ActorMark } from "../actor-ref.js";
import { ActionMenu, type MenuAction } from "../desktop/action-menu.js";
import { PEOPLE_FILTER_WORDS } from "../member-rows.js";

const FILTER = "Filter";

export const FORMER_PEOPLE_KEY = "former";

const FORMER_WORDS = "Former members";

export interface FilterPerson {
  readonly key: string;
  readonly label: string;
  readonly face: ReactNode;
  readonly count: number;
  readonly named: boolean;
}

export interface FiledUnder {
  readonly key: string;
  readonly actor: Actor;
}

export function filterPeople(filed: readonly FiledUnder[]): readonly FilterPerson[] {
  const byKey = new Map<string, FilterPerson>();

  for (const { key, actor } of filed) {
    const known = byKey.get(key);

    if (known !== undefined) {
      byKey.set(key, { ...known, count: known.count + 1 });
      continue;
    }

    const former = key === FORMER_PEOPLE_KEY;
    const you = actor.kind === ACTOR_KIND.PERSON && actor.you;
    const label = former ? FORMER_WORDS : you ? PEOPLE_FILTER_WORDS.ME : actorName(actor);
    const face = former ? <GLYPH.PEOPLE /> : <ActorMark actor={actor} size={ACTOR_SIZE.INLINE} />;
    byKey.set(key, { key, label, face, count: 1, named: !former && !you });
  }

  const rank = (person: FilterPerson) =>
    person.label === PEOPLE_FILTER_WORDS.ME ? 0 : person.key === FORMER_PEOPLE_KEY ? 2 : 1;

  return [...byKey.values()].sort(
    (one, other) => rank(one) - rank(other) || one.label.localeCompare(other.label),
  );
}

export function toggled(set: ReadonlySet<string>, key: string): ReadonlySet<string> {
  const next = new Set(set);

  if (!next.delete(key)) next.add(key);

  return next;
}

interface PeopleFilterProps {
  field: string;
  people: readonly FilterPerson[];
  kept: ReadonlySet<string>;
  onKept: (kept: ReadonlySet<string>) => void;
}

export function PeopleFilter({
  field,
  people,
  kept,
  onKept,
}: PeopleFilterProps): React.JSX.Element {
  const menu = useMenu(true);

  const rows: MenuAction[] = people.map((person) => ({
    label: person.label,
    replayMasked: person.named,
    icon: <>{person.face}</>,
    detail: String(person.count),
    checked: kept.has(person.key),
    stays: true,
    onSelect: () => onKept(toggled(kept, person.key)),
  }));

  return (
    <>
      <CornerDot shown={kept.size > 0}>
        <Tooltip label={FILTER} fixedCopy>
          <IconButton icon={<ListFilterIcon />} label={FILTER} {...menu.trigger()} />
        </Tooltip>
      </CornerDot>
      {menu.drawn === undefined ? null : (
        <ActionMenu
          label={FILTER}
          menu={menu.drawn}
          heading={field}
          groups={[rows]}
          onClose={menu.close}
        />
      )}
    </>
  );
}

export function PeopleFilterChips({
  field,
  people,
  kept,
  onKept,
}: PeopleFilterProps): React.JSX.Element | null {
  const listed = people.filter((person) => kept.has(person.key));

  if (listed.length === 0) return null;

  return (
    <Inline gap={GAP.TIGHT}>
      {listed.map((person) => {
        const name = `${field} ${person.label === PEOPLE_FILTER_WORDS.ME ? "me" : person.label}`;

        return (
          <Chip
            key={person.key}
            look={CHIP_LOOK.FILTER}
            removeLabel={`Remove filter: ${name}`}
            onRemove={() => onKept(toggled(kept, person.key))}
          >
            {person.face}
            <ChipName>
              <ReplayWords masked={person.named}>{name}</ReplayWords>
            </ChipName>
          </Chip>
        );
      })}
      {kept.size === 0 ? null : (
        <Button variant={BUTTON_VARIANT.QUIET} onClick={() => onKept(new Set())}>
          Clear
        </Button>
      )}
    </Inline>
  );
}
