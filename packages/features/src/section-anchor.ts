export const HEADING_ANCHOR_DROPPED = /[^\p{L}\p{M}\p{N}\p{Pc} -]/gu;

export function headingAnchor(heading: string): string {
  return heading.toLowerCase().replace(HEADING_ANCHOR_DROPPED, "").replace(/ /gu, "-");
}

export function sectionAnchors(headings: readonly string[]): readonly string[] {
  const taken = new Map<string, number>();

  return headings.map((heading) => {
    const spelled = headingAnchor(heading);

    if (spelled === "") return "";
    let anchor = spelled;

    while (taken.has(anchor)) {
      const count = (taken.get(spelled) ?? 0) + 1;
      taken.set(spelled, count);
      anchor = `${spelled}-${count}`;
    }

    taken.set(anchor, 0);

    return anchor;
  });
}
