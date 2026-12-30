import type { PictureSourceView } from "@repo/features/picture-source-wire";
import { useState } from "react";

function uriOf(view: PictureSourceView | undefined): string | undefined {
  return view === undefined || "failure" in view ? undefined : view.uri;
}

export function useBuiltPicture({
  uri,
  fresh,
  failed,
}: {
  readonly uri: string | undefined;
  readonly fresh: PictureSourceView | undefined;
  readonly failed: boolean;
}): PictureSourceView | undefined {
  const [built, setBuilt] = useState(fresh);
  const next = !failed && built !== undefined && uriOf(built) === uri ? built : fresh;

  if (next !== built) setBuilt(next);

  return next;
}
