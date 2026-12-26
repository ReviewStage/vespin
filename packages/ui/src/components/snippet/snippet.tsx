import { type ComponentProps, createContext, type ReactNode, useContext } from "react";
import { cn } from "../../cn.js";
import { ShadcnInput } from "../../shadcn/input.js";
import { BUTTON_SIZE } from "../button/button.js";
import { CopyButton, type CopyButtonProps } from "../copy-button/copy-button.js";

export const SNIPPET_WIDTH = {
  FULL: "full",
  CONTROL: "control",
} as const;

export type SnippetWidth = (typeof SNIPPET_WIDTH)[keyof typeof SNIPPET_WIDTH];

const SNIPPET_WIDTH_CLASS = {
  [SNIPPET_WIDTH.FULL]: "w-full min-w-0",
  [SNIPPET_WIDTH.CONTROL]: "w-snippet max-w-full",
} as const satisfies Record<SnippetWidth, string>;

const SnippetContext = createContext<string | undefined>(undefined);

function useSnippetCode(): string {
  const code = useContext(SnippetContext);

  if (code === undefined) throw new Error("A snippet's parts must be drawn inside one");

  return code;
}

export function Snippet({
  code,
  width = SNIPPET_WIDTH.FULL,
  children,
}: {
  code: string;
  width?: SnippetWidth | undefined;
  children: ReactNode;
}): React.JSX.Element {
  return (
    <SnippetContext value={code}>
      <div
        data-slot="snippet"
        className={cn(
          "flex h-control items-center gap-ui-8 rounded-control border border-border bg-well pr-ui-2 pl-list-inset font-mono text-label text-code pointer-coarse:text-touch",
          SNIPPET_WIDTH_CLASS[width],
        )}
      >
        {children}
      </div>
    </SnippetContext>
  );
}

export function SnippetAddon({ children }: { children: ReactNode }): React.JSX.Element {
  return <span className="flex flex-none items-center">{children}</span>;
}

export function SnippetText({ children }: { children: ReactNode }): React.JSX.Element {
  return (
    <span className="select-none text-muted-foreground" aria-hidden="true">
      {children}
    </span>
  );
}

export function SnippetInput({
  label,
  ...props
}: Omit<
  ComponentProps<typeof ShadcnInput>,
  "aria-label" | "className" | "readOnly" | "type" | "value"
> & {
  label: string;
}): React.JSX.Element {
  return (
    <ShadcnInput
      {...props}
      type="text"
      readOnly
      aria-label={label}
      value={useSnippetCode()}
      className="h-auto flex-1 rounded-none border-0 bg-transparent px-0 font-mono text-label text-code focus:bg-transparent pointer-coarse:text-touch"
    />
  );
}

export function SnippetCopyButton({
  what,
  copy,
}: Pick<CopyButtonProps, "what" | "copy">): React.JSX.Element {
  return <CopyButton text={useSnippetCode()} what={what} copy={copy} size={BUTTON_SIZE.COMPACT} />;
}
