import type { AdminCatalog } from "@repo/features/admin-catalog-wire";
import { readFailedWords } from "@repo/features/words";
import {
  CodeCard,
  DIALOG_SIZE,
  Dialog,
  DialogActions,
  Fact,
  Facts,
  GAP,
  Stack,
  Text,
} from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { copyThroughShell } from "../../copy-feedback.js";
import { useAdminDoors } from "../admin-doors.js";
import { adminCatalogQuery, useAdminSignOut } from "../admin-queries.js";
import { type AdminScreenShell, adminReadView } from "../admin-read-view.js";
import { AdminPage } from "../chrome/page-header.js";
import { PageSkeleton } from "../chrome/page-skeleton.js";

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
  const { reads, gate } = useAdminDoors();
  const read = useQuery({ ...adminCatalogQuery(reads), enabled: !gate.heldAtGate?.() });
  const withdraw = useAdminSignOut(onSignOut);
  const signOut = () => withdraw.mutate();

  return adminReadView({
    read,
    gate,
    email: account?.email,
    onSignOut: signOut,
    failure: CATALOG_ERROR,
    loading: () =>
      frame(
        <PageSkeleton title={title} note={CATALOG_NOTE} controls={null}>
          {sections(undefined)}
        </PageSkeleton>,
      ),
    failed: (error) =>
      frame(
        <AdminPage title={title} note={CATALOG_NOTE} controls={null}>
          {error}
        </AdminPage>,
      ),
    ready: (catalog, refreshed) =>
      frame(
        <AdminPage title={title} note={CATALOG_NOTE} controls={null}>
          {refreshed(sections(catalog))}
        </AdminPage>,
      ),
  });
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
          <CodeCard
            key={block.title}
            title={block.title}
            code={block.code}
            copy={copyThroughShell}
          />
        ))}
      </Stack>
    </Dialog>
  );
}
