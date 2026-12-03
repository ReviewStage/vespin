const UNSEND_REFUSED = "The refused message was not let go.";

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
