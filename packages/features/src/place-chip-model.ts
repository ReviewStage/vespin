import {
  type Entity,
  entityKindName,
  entityName,
  entityOfDestination,
  type KnownNames,
  NOTHING_SAID,
} from "./entity-kind.js";
import {
  LINK_DESTINATION,
  type LinkDestination,
  pageOfPlace,
  type ReadLink,
  readLink,
  taskNumberOf,
  withTaskId,
} from "./link-grammar.js";
import { bareAddressesIn, type NumberedTaskIdOf } from "./mention-link.js";

export const PLACE_WITHIN = {
  ON: "on",
  IN: "in",
} as const;

export type PlaceWithinAt = (typeof PLACE_WITHIN)[keyof typeof PLACE_WITHIN];

export const PLACE_WITHIN_WORDS: Readonly<Record<PlaceWithinAt, string>> = {
  [PLACE_WITHIN.ON]: "On",
  [PLACE_WITHIN.IN]: "In",
};

export interface PlaceWithin {
  readonly at: PlaceWithinAt;
  readonly place: LinkDestination;
  readonly name: string;
}

export interface PlaceChipLook {
  readonly name: string;
  readonly within: readonly PlaceWithin[];
}

function taskOf(place: LinkDestination): string | undefined {
  if (place.kind === LINK_DESTINATION.TASK || place.kind === LINK_DESTINATION.VERSION)
    return undefined;

  return "taskId" in place ? place.taskId : undefined;
}

function onPlaceOf(place: LinkDestination): LinkDestination | undefined {
  if (place.kind === LINK_DESTINATION.COMMENT) return pageOfPlace(place);

  if (place.kind !== LINK_DESTINATION.PULL_REQUEST_THREAD) return undefined;
  const changes = { kind: LINK_DESTINATION.CHANGES, agentId: place.agentId } as const;

  return place.taskId === undefined ? changes : { ...changes, taskId: place.taskId };
}

function heldName(place: LinkDestination, known: KnownNames): string | undefined {
  return entityName(entityOfDestination(place), known, NOTHING_SAID).held;
}

function withinOf(place: LinkDestination, known: KnownNames): readonly PlaceWithin[] {
  const on = onPlaceOf(place);
  const onName = on === undefined ? undefined : heldName(on, known);
  const taskId = taskOf(place);
  const task = taskId === undefined ? undefined : known.tasks.get(taskId);

  return [
    ...(on === undefined || onName === undefined
      ? []
      : [{ at: PLACE_WITHIN.ON, place: on, name: onName }]),
    ...(taskId === undefined || task === undefined
      ? []
      : [{ at: PLACE_WITHIN.IN, place: { kind: LINK_DESTINATION.TASK, taskId }, name: task }]),
  ];
}

export function placeChipLook(
  place: LinkDestination,
  label: string | undefined,
  known: KnownNames,
): PlaceChipLook {
  const entity = entityOfDestination(place);
  const { live, held } = entityName(entity, known, NOTHING_SAID);
  const name = (live ? (held ?? label) : (label ?? held)) ?? entityKindName(entity.kind);

  return { name, within: withinOf(place, known) };
}

export function heldChipName(
  entity: Entity,
  shown: string,
  bare: boolean,
  known: KnownNames,
): string {
  const { live, held } = entityName(entity, known, NOTHING_SAID);

  if (held === undefined) return shown;

  return live || bare ? held : shown;
}

export interface PlainLinkNames {
  readonly known: KnownNames;
  readonly taskIdOf: NumberedTaskIdOf;
}

function foundPlace(link: ReadLink, taskIdOf: NumberedTaskIdOf): LinkDestination {
  const number = taskNumberOf(link.place);

  if (number === undefined) return link.place;
  const taskId = taskIdOf({ workspace: link.workspace, number });

  return taskId === undefined ? link.place : withTaskId(link.place, taskId);
}

export function placesSpelledIn(words: string): readonly ReadLink[] {
  return bareAddressesIn(words).flatMap((link) => {
    const read = readLink(link.target);

    return read === undefined ? [] : [read];
  });
}

export function namedPlainLinks(words: string, names: PlainLinkNames): string {
  let said = "";
  let from = 0;

  for (const link of bareAddressesIn(words)) {
    const read = readLink(link.target);

    if (read === undefined) continue;
    const place = foundPlace(read, names.taskIdOf);
    said += words.slice(from, link.start) + placeChipLook(place, undefined, names.known).name;
    from = link.end;
  }

  return said + words.slice(from);
}
