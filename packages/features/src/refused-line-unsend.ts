/**
 * refused-line-unsend.ts -- how a client lets a refused line go: Edit lays its words back in the box at once, Delete only where the host refuses the letting go, and a refusal is logged.
 *
 * A line the service refused stands in the transcript marked Not delivered,
 * offering Edit and Delete, each of which asks the host to let it go
 * (`AGENTS_UNSEND`, `AGENTS_CHAT_UNSEND`). The panel's composer and the iOS
 * app's both settle that ask here, so the two never drift: a letting go the
 * host refuses is logged, and its words and pictures are laid back in the box,
 * a Delete's too, so a line whose letting go did not land never leaves its
 * words with nowhere to stand.
 */

/** What a refused letting go is logged as. */
const UNSEND_REFUSED = "The refused message was not let go.";

/**
 * Settles `unsend`, the host's letting go of a refused line: `handBack` lays
 * the line's words and pictures back in the box at once where `edits`, and
 * otherwise only once the host refuses it, which is logged either way.
 */
export function letRefusedLineGo(
  unsend: Promise<unknown>,
  edits: boolean,
  handBack: () => void,
): void {
  if (edits) handBack();
  void unsend.catch((cause: unknown) => {
    console.error(UNSEND_REFUSED, cause);

    if (!edits) handBack();
  });
}
