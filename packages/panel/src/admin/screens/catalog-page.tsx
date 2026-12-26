import type { AdminCatalog } from "@repo/features/admin-catalog-wire";
import { readFailedWords } from "@repo/features/words";
import {
  CodeBlock,
  CodeBlockActions,
  CodeBlockCopyButton,
  CodeBlockFilename,
  CodeBlockHeader,
  CodeBlockTitle,
  DIALOG_SIZE,
  Dialog,
  DialogActions,
  Fact,
  Facts,
  GAP,
  Stack,
  Text,
} from "@repo/ui";
import { useState } from "react";
import { copyThroughShell } from "../../copy-feedback.js";
import { adminCatalogQuery, useAdminRead } from "../admin-queries.js";
import type { AdminScreenShell } from "../admin-read-view.js";
import { AdminReadPage } from "../chrome/admin-read-page.js";

const CATALOG_NOTE = "This deploy";

const CATALOG_ERROR = readFailedWords("catalog");

export function CatalogPage({
  title,
  account,
  onSignOut,
  frame,
  sections,
}: AdminScreenShell & {
  title: string;
  sections: (catalog: AdminCatalog | undefined) => React.JSX.Element;
}): React.JSX.Element {
  const { read, gate } = useAdminRead(adminCatalogQuery);

  return (
    <AdminReadPage
      read={read}
      gate={gate}
      failure={CATALOG_ERROR}
      title={title}
      note={CATALOG_NOTE}
      controls={null}
      account={account}
      onSignOut={onSignOut}
      frame={frame}
      sections={sections}
    />
  );
}

interface CatalogDetailBlock {
  title: string;
  code: string;
}

export interface CatalogDetail {
  title: string;
  facts: readonly { label: string; value: React.ReactNode }[];
  prose?: string | undefined;
  blocks: readonly CatalogDetailBlock[];
}

export function useCatalogDetail<Row>() {
  const [shown, setShown] = useState<Row | undefined>(undefined);
  const [open, setOpen] = useState(false);

  return {
    shown,
    open,
    show: (row: Row) => {
      setShown(row);
      setOpen(true);
    },
    close: () => setOpen(false),
    exited: () => setShown(undefined),
  };
}

export function CatalogDetailDialog({
  detail,
  open,
  onClose,
  onExited,
}: {
  detail: CatalogDetail | undefined;
  open: boolean;
  onClose: () => void;
  onExited: () => void;
}): React.JSX.Element | null {
  if (detail === undefined) return null;

  return (
    <Dialog
      open={open}
      title={detail.title}
      size={DIALOG_SIZE.WIDE}
      onDismiss={onClose}
      onExited={onExited}
      actions={<DialogActions onDone={onClose} />}
    >
      <Stack gap={GAP.FIELD}>
        <Facts>
          {detail.facts.map((fact) => (
            <Fact key={fact.label} label={fact.label}>
              {fact.value}
            </Fact>
          ))}
        </Facts>
        {detail.prose === undefined ? null : <Text>{detail.prose}</Text>}
        {detail.blocks.map((block) => (
          <CodeBlock key={block.title} code={block.code}>
            <CodeBlockHeader>
              <CodeBlockTitle>
                <CodeBlockFilename>{block.title}</CodeBlockFilename>
              </CodeBlockTitle>
              <CodeBlockActions>
                <CodeBlockCopyButton copy={copyThroughShell} />
              </CodeBlockActions>
            </CodeBlockHeader>
          </CodeBlock>
        ))}
      </Stack>
    </Dialog>
  );
}
