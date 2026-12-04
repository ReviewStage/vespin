import type { PdfPagesProps } from "@repo/ui/pdf-pages";

export interface PdfModule {
  readonly PdfPages: (props: PdfPagesProps) => React.JSX.Element;
  readonly worker: () => Worker | undefined;
}
