import {
  ATTACHMENT_STATE,
  ATTACHMENTS_VARIANT,
  AttachmentRef,
  Attachments,
  type AttachmentsVariant,
  BUTTON_VARIANT,
  Button,
  DocumentIcon,
  GAP,
  ImageIcon,
  Stack,
} from "@repo/ui";
import { useState } from "react";
import type { Example } from "../example";
import { CatalogSection } from "../section";
import { PICTURE } from "./fixture-pictures";
import { SampleAttachment } from "./sample-attachment";

const PHONE_PICTURE = `data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 45 96"><rect width="45" height="96" fill="#f4efe6"/><rect x="4" y="10" width="26" height="4" rx="1" fill="#2b2b2b"/><rect x="4" y="22" width="37" height="18" rx="2" fill="#d9d2c5"/><rect x="4" y="46" width="37" height="22" rx="3" fill="#fff" stroke="#d9d2c5"/></svg>',
)}`;

const WIDE_PICTURE = `data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 48"><defs><linearGradient id="w" x2="1"><stop offset="0" stop-color="#f4b26a"/><stop offset="1" stop-color="#c8513d"/></linearGradient></defs><rect width="160" height="48" fill="url(#w)"/><path d="M0 38l30-16 26 12 34-20 40 18 30-8v24H0z" fill="#0004"/></svg>',
)}`;

interface SampleFile {
  readonly name: string;
  readonly image?: string;
  readonly detail?: string;
  readonly peek?: string;
  readonly openable: boolean;
}

const PICTURES: readonly SampleFile[] = [
  { name: "screenshot.png", image: PICTURE, openable: true },
  { name: "phone.png", image: PHONE_PICTURE, openable: true },
  { name: "panorama.png", image: WIDE_PICTURE, openable: true },
];

const DOCUMENTS: readonly SampleFile[] = [
  { name: "spec.pdf", detail: "48 kB", openable: true },
  {
    name: "quarterly-revenue-forecast-with-every-region-broken-out.csv",
    detail: "1.2 MB",
    openable: true,
  },
  {
    name: "Pasted text 1.txt",
    detail: "48 lines",
    peek: "TypeError: Cannot read properties of undefined (reading 'id')\n    at rowOf (inbox-model.ts:695)\n    at render (inbox-pane.tsx:407)",
    openable: true,
  },
  { name: "trace.txt", openable: false },
];

function AttachmentRow({
  variant,
  sample,
  busy = false,
}: {
  variant: AttachmentsVariant;
  sample: readonly SampleFile[];
  busy?: boolean;
}): React.JSX.Element {
  const [files, setFiles] = useState(sample);
  const [opened, setOpened] = useState<string>();

  return (
    <>
      <Attachments variant={variant} label="Attached files">
        {files.map((file) => (
          <SampleAttachment
            key={file.name}
            data={{
              name: file.name,
              image: file.image,
              icon: <DocumentIcon />,
              detail: file.detail,
            }}
            peek={file.peek}
            onOpen={file.openable ? () => setOpened(file.name) : undefined}
            onRemove={() => setFiles((now) => now.filter((each) => each !== file))}
            removeDisabled={busy}
          />
        ))}
      </Attachments>
      <p>{opened === undefined ? "Nothing opened" : `Opened ${opened}`}</p>
    </>
  );
}

function UploadingRow(): React.JSX.Element {
  const [landed, setLanded] = useState(false);
  const state = landed ? ATTACHMENT_STATE.READY : ATTACHMENT_STATE.UPLOADING;

  return (
    <>
      <Stack gap={GAP.CONTROL}>
        <Attachments label="Pictures going up">
          <SampleAttachment data={{ name: "screenshot.png", image: PICTURE }} state={state} />
        </Attachments>
        <Attachments variant={ATTACHMENTS_VARIANT.INLINE} label="Files going up">
          <SampleAttachment
            data={{ name: "spec.pdf", icon: <DocumentIcon />, detail: "48 kB" }}
            state={state}
          />
        </Attachments>
      </Stack>
      <Button variant={BUTTON_VARIANT.OUTLINE} onClick={() => setLanded((now) => !now)}>
        {landed ? "Send again" : "Land them"}
      </Button>
    </>
  );
}

function PicturesInWords(): React.JSX.Element {
  const [opened, setOpened] = useState<string>();

  return (
    <>
      <p>
        Make this{" "}
        <AttachmentRef name="Picture 1" image={PICTURE} onOpen={() => setOpened("Picture 1")} />{" "}
        look like this{" "}
        <AttachmentRef
          name="Picture 2"
          image={WIDE_PICTURE}
          onOpen={() => setOpened("Picture 2")}
        />
        , not like <AttachmentRef name="Picture 3" />, as{" "}
        <AttachmentRef
          name="spec.pdf"
          glyph={<DocumentIcon />}
          onOpen={() => setOpened("spec.pdf")}
        />{" "}
        says, not <AttachmentRef name="notes.txt" glyph={<DocumentIcon />} />.
      </p>
      <p>{opened === undefined ? "Nothing opened" : `Opened ${opened}`}</p>
    </>
  );
}

function AttachmentsSections(): React.JSX.Element {
  return (
    <>
      <CatalogSection id="attachments-grid" title="Pictures">
        <AttachmentRow variant={ATTACHMENTS_VARIANT.GRID} sample={PICTURES} />
      </CatalogSection>
      <CatalogSection id="attachments-comments" title="With open comments">
        <Attachments label="Pictures with comments">
          <SampleAttachment data={{ name: "screenshot.png", image: PICTURE }} comments={2} />
        </Attachments>
      </CatalogSection>
      <CatalogSection id="attachments-inline" title="Files">
        <AttachmentRow variant={ATTACHMENTS_VARIANT.INLINE} sample={DOCUMENTS} />
      </CatalogSection>
      <CatalogSection id="attachments-busy" title="While sending">
        <AttachmentRow variant={ATTACHMENTS_VARIANT.GRID} sample={PICTURES} busy />
      </CatalogSection>
      <CatalogSection id="attachments-failed" title="Failed">
        <Stack gap={GAP.CONTROL}>
          <Attachments label="Pictures not kept">
            <SampleAttachment
              data={{ name: "chart.png", icon: <ImageIcon /> }}
              state={ATTACHMENT_STATE.FAILED}
            />
          </Attachments>
          <Attachments variant={ATTACHMENTS_VARIANT.INLINE} label="Files not kept">
            <SampleAttachment
              data={{ name: "full-page.png", icon: <ImageIcon />, detail: "6.2 MB" }}
              state={ATTACHMENT_STATE.FAILED}
              failure="Not kept"
            />
          </Attachments>
        </Stack>
      </CatalogSection>
      <CatalogSection id="attachments-uploading" title="Going up">
        <UploadingRow />
      </CatalogSection>
      <CatalogSection id="attachment-ref-words" title="Files in a message's words">
        <PicturesInWords />
      </CatalogSection>
      <CatalogSection id="attachments-narrow" title="Narrow column, long names">
        <div className="catalog-narrow">
          <AttachmentRow variant={ATTACHMENTS_VARIANT.INLINE} sample={DOCUMENTS} />
        </div>
      </CatalogSection>
    </>
  );
}

export const ATTACHMENTS_EXAMPLE: Example = {
  id: "attachments",
  title: "Attachments",
  Render: AttachmentsSections,
};
