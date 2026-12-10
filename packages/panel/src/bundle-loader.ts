import type { DiagramModule } from "@repo/ui/diagram-contract";
import { queryOptions, useQueryClient } from "@tanstack/react-query";
import { createContext, useCallback, useContext } from "react";
import type { DescriptionEditorModule } from "./description-editor/contract.js";
import type { DiffViewModule } from "./diff-view/contract.js";
import type { FileTreeModule } from "./file-tree/contract.js";
import type { PdfModule } from "./pdf/contract.js";
import type { TerminalModule } from "./terminal/contract.js";
import { IDLE_TIMEOUT_MS, useWhenIdle } from "./use-when-idle.js";

export type BundleImporter<A> = () => Promise<A>;

export interface SideBundleImporters {
  readonly descriptionEditor: BundleImporter<DescriptionEditorModule>;
  readonly fileTree: BundleImporter<FileTreeModule>;
  readonly terminal: BundleImporter<TerminalModule>;
  readonly diagram: BundleImporter<DiagramModule>;
  readonly diffView: BundleImporter<DiffViewModule>;
  readonly pdf: BundleImporter<PdfModule>;
}

export type SideBundles = {
  readonly [Bundle in keyof SideBundleImporters]: SideBundle<
    Awaited<ReturnType<SideBundleImporters[Bundle]>>
  >;
};

export const TREE_LOAD_FAILED = "The files could not be shown.";

export const TERMINAL_LOAD_FAILED = "The terminal could not be shown.";

export const DIFF_LOAD_FAILED = "The diff could not be shown.";

export const DIAGRAM_REFUSED_LINE = "This diagram could not be drawn.";

export const PDF_REFUSED_LINE = "This PDF could not be shown.";

const LOAD_FAILED = {
  descriptionEditor: "The editor could not be loaded.",
  fileTree: TREE_LOAD_FAILED,
  terminal: TERMINAL_LOAD_FAILED,
  diagram: DIAGRAM_REFUSED_LINE,
  diffView: DIFF_LOAD_FAILED,
  pdf: PDF_REFUSED_LINE,
} as const satisfies { readonly [Bundle in keyof SideBundleImporters]: string };

const SIDE_BUNDLE_IMPORTERS: SideBundleImporters = {
  descriptionEditor: () =>
    import("./description-editor/index.js").then((entry) => entry.descriptionEditor),
  fileTree: () => import("./file-tree/index.js").then((entry) => entry.fileTree),
  terminal: () => import("./terminal/index.js").then((entry) => entry.terminal),
  diagram: () => import("./diagram/index.js").then((entry) => entry.diagram),
  diffView: () => import("./diff-view/index.js").then((entry) => entry.diffView),
  pdf: () => import("./pdf/index.js").then((entry) => entry.pdf),
};

function bundleQuery<A>(name: keyof SideBundleImporters, importer: BundleImporter<A>) {
  return queryOptions({
    queryKey: ["side-bundle", name] as const,
    queryFn: () =>
      importer().catch((cause: unknown) => Promise.reject(new Error(LOAD_FAILED[name], { cause }))),
    staleTime: Number.POSITIVE_INFINITY,
    gcTime: Number.POSITIVE_INFINITY,
    retry: false,
  });
}

export type SideBundle<A> = ReturnType<typeof bundleQuery<A>>;

export function sideBundles(importers: Partial<SideBundleImporters> = {}): SideBundles {
  const reach: SideBundleImporters = { ...SIDE_BUNDLE_IMPORTERS, ...importers };

  return {
    descriptionEditor: bundleQuery("descriptionEditor", reach.descriptionEditor),
    fileTree: bundleQuery("fileTree", reach.fileTree),
    terminal: bundleQuery("terminal", reach.terminal),
    diagram: bundleQuery("diagram", reach.diagram),
    diffView: bundleQuery("diffView", reach.diffView),
    pdf: bundleQuery("pdf", reach.pdf),
  };
}

export const SIDE_BUNDLES = sideBundles();

export const SideBundlesContext = createContext<SideBundles>(SIDE_BUNDLES);

export function useSideBundles(): SideBundles {
  return useContext(SideBundlesContext);
}

export function useWarmComposerWhenIdle(): void {
  const client = useQueryClient();
  const { descriptionEditor } = useSideBundles();

  const warm = useCallback(() => {
    void client.fetchQuery(descriptionEditor).then(
      (module) => module.warmComposer(),
      () => undefined,
    );
  }, [client, descriptionEditor]);

  useWhenIdle(warm, IDLE_TIMEOUT_MS.PREFETCH);
}

export function usePrefetchEditorBundle(): () => void {
  const client = useQueryClient();
  const { descriptionEditor } = useSideBundles();

  return useCallback(() => {
    void client.prefetchQuery(descriptionEditor);
  }, [client, descriptionEditor]);
}

export function useOnceEditorLoaded(): (then: () => void) => void {
  const client = useQueryClient();
  const { descriptionEditor } = useSideBundles();

  return useCallback(
    (then: () => void) => {
      if (client.getQueryData(descriptionEditor.queryKey) !== undefined) return then();
      void client.fetchQuery(descriptionEditor).then(then, then);
    },
    [client, descriptionEditor],
  );
}
