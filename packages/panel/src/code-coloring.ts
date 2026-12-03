import type { CodeLines } from "@repo/features/tasks-view";
import { ACT_KIND, COLORED_CODE_MAX_CHARS, FENCE_LANGUAGE_MAX_CHARS } from "@repo/host/acts";
import { keepPreviousData, type QueryClient, queryOptions, useQuery } from "@tanstack/react-query";
import { askAct } from "./act.js";
import { QUERY_ROOT } from "./query-keys.js";

export function coloringQueryOptions(language: string, code: string) {
  return queryOptions({
    queryKey: [QUERY_ROOT.CODE_COLORING, language, code],
    queryFn: (): Promise<CodeLines | null> =>
      askAct(ACT_KIND.TASKS_COLOR_CODE, { language, code }).catch(() => null),
    staleTime: Number.POSITIVE_INFINITY,
    retry: false,
  });
}

export function colorable(language: string, code: string): boolean {
  return (
    language !== "" &&
    language.length <= FENCE_LANGUAGE_MAX_CHARS &&
    code.trim() !== "" &&
    code.length <= COLORED_CODE_MAX_CHARS
  );
}

export function heldColoring(
  client: QueryClient,
  language: string,
  code: string,
): Promise<CodeLines | null> {
  return colorable(language, code)
    ? client.fetchQuery(coloringQueryOptions(language, code))
    : Promise.resolve(null);
}

export function useTypedCodeColoring(language: string, code: string): CodeLines | undefined {
  const asking = colorable(language, code);

  const coloring = useQuery({
    ...coloringQueryOptions(language, code),
    enabled: asking,
    placeholderData: keepPreviousData,
  });

  return asking ? (coloring.data ?? undefined) : undefined;
}
