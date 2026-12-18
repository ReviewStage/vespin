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
  type ReadLink,
  readLink,
  taskNumberOf,
  withTaskId,
} from "./link-grammar.js";
import { bareAddressesIn, type NumberedTaskIdOf } from "./mention-link.js";

export interface PlaceChipWithin {
  readonly task: string;
  readonly page: string | undefined;
}

export interface PlaceChipLook {
  readonly name: string;
  readonly within: PlaceChipWithin | undefined;
}

function taskOf(place: LinkDestination): string | undefined {
  if (place.kind === LINK_DESTINATION.TASK || place.kind === LINK_DESTINATION.VERSION)
    return undefined;

  return "taskId" in place ? place.taskId : undefined;
}

function commentPageTitle(place: LinkDestination, known: KnownNames): string | undefined {
  return place.kind === LINK_DESTINATION.COMMENT && place.pageId !== undefined
    ? known.pages.get(place.pageId)
    : undefined;
}

export function placeChipLook(
  place: LinkDestination,
  label: string | undefined,
  known: KnownNames,
): PlaceChipLook {
  const taskId = taskOf(place);
  const under = taskId === undefined ? undefined : known.tasks.get(taskId);
  const page = commentPageTitle(place, known);
  const entity = entityOfDestination(place);
  const { live, held } = entityName(entity, known, NOTHING_SAID);
  const name = (live ? (held ?? label) : (label ?? held)) ?? entityKindName(entity.kind);

  return { name, within: under === undefined ? undefined : { task: under, page } };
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
