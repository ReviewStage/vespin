const SHORTHAND = /\s+/u;

const OUTLINE_CLEARANCE = "--document-outline-clearance";

export const OUTLINE_ROOM = "--document-outline-room";

export function outlineEdge(scrollbar: number): string {
  return `max(${Math.max(0, scrollbar)}px, var(${OUTLINE_CLEARANCE}))`;
}

export function outlineRoomAt(room: string, zoom: number): string {
  if (room === "" || !(zoom > 0) || zoom === 1) return room;

  return `calc(${room} / ${zoom})`;
}

export function insetBeside(inset: string, room: string): string {
  const sides = inset
    .trim()
    .split(SHORTHAND)
    .filter((side) => side !== "");

  if (sides.length === 0 || room === "") return inset;
  const [top, right = top, bottom = top, left = right] = sides;

  return `${top} calc(${right} + ${room}) ${bottom} ${left}`;
}

export function scrollbarWidth(document: Document): number {
  const probe = document.createElement("div");
  probe.style.cssText =
    "position:absolute;top:0;left:0;width:100px;height:100px;overflow:scroll;scrollbar-width:thin;visibility:hidden;pointer-events:none";
  document.body.append(probe);
  const width = probe.offsetWidth - probe.clientWidth;
  probe.remove();

  return width;
}
