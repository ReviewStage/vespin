import { forgetMarkdownTrees } from "@repo/ui/markdown-trees";
import { queryOptions, useQueryClient } from "@tanstack/react-query";
import { useCallback } from "react";
import type * as RehypeRaw from "rehype-raw";

let parser: typeof RehypeRaw.default | undefined;

const rehypeRaw: typeof RehypeRaw.default = (options) => (tree, file) =>
  parser === undefined ? tree : parser(options)(tree, file);

export default rehypeRaw;

export const markdownHtmlParserQuery = queryOptions({
  queryKey: ["markdown-html-parser"] as const,
  queryFn: () =>
    import("rehype-raw").then(
      (module) => {
        parser = module.default;
        forgetMarkdownTrees();

        return true;
      },
      () => false,
    ),
  staleTime: Number.POSITIVE_INFINITY,
  gcTime: Number.POSITIVE_INFINITY,
  retry: false,
});

export function usePrefetchMarkdownHtmlParser(): () => void {
  const client = useQueryClient();

  return useCallback(() => {
    void client.prefetchQuery(markdownHtmlParserQuery);
  }, [client]);
}
