import { ATTACHMENT_STATE, AttachmentRef, BUTTON_VARIANT, Button, DocumentIcon } from "@repo/ui";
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
  readonly openable: boolean;
}

const FILES: readonly SampleFile[] = [
  { name: "screenshot.png", image: PICTURE, openable: true },
  { name: "phone.png", image: PHONE_PICTURE, openable: true },
  { name: "panorama.png", image: WIDE_PICTURE, openable: true },
  { name: "spec.pdf", detail: "48 kB", openable: true },
  {
    name: "quarterly-revenue-forecast-with-every-region-broken-out.csv",
    detail: "1.2 MB",
    openable: true,
  },
  {
    name: "Pasted text 1.txt",
    detail: "48 lines",
    openable: true,
  },
  { name: "trace.txt", openable: false },
];

function AttachmentRow({ busy }: { busy: boolean }): React.JSX.Element {
  const [files, setFiles] = useState(FILES);
  const [opened, setOpened] = useState<string>();

  return (
    <>
      <ul className="catalog-attachments" aria-label="Attached files">
        {files.map((file) => (
          <SampleAttachment
            key={file.name}
            name={file.name}
            image={file.image}
            detail={file.detail}
            onOpen={file.openable ? () => setOpened(file.name) : undefined}
            onRemove={() => setFiles((now) => now.filter((each) => each !== file))}
            removeDisabled={busy}
          />
        ))}
      </ul>
      <p>{opened === undefined ? "Nothing opened" : `Opened ${opened}`}</p>
    </>
  );
}

function CommentedRow(): React.JSX.Element {
  const [opened, setOpened] = useState<string>();

  return (
    <>
      <ul className="catalog-attachments" aria-label="Files with open comments">
        <SampleAttachment
          name="commented.png"
          image={PICTURE}
          detail="12 kB"
          onOpen={() => setOpened("commented.png")}
          openComments={2}
          onOpenComments={() => setOpened("its comments")}
        />
      </ul>
      <p>{opened === undefined ? "Nothing opened" : `Opened ${opened}`}</p>
    </>
  );
}

function UploadingRow(): React.JSX.Element {
  const [landed, setLanded] = useState(false);
  const state = landed ? ATTACHMENT_STATE.DONE : ATTACHMENT_STATE.UPLOADING;

  return (
    <>
      <ul className="catalog-attachments" aria-label="Files going up">
        <SampleAttachment
          name="screenshot.png"
          image={PICTURE}
          detail={landed ? "12 kB" : "Uploading"}
          state={state}
        />
        <SampleAttachment name="spec.pdf" detail={landed ? "48 kB" : "Uploading"} state={state} />
      </ul>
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

function Attachments(): React.JSX.Element {
  return (
    <>
      <CatalogSection id="attachment-row" title="A message's files">
        <AttachmentRow busy={false} />
      </CatalogSection>
      <CatalogSection id="attachment-busy" title="While sending">
        <AttachmentRow busy />
      </CatalogSection>
      <CatalogSection id="attachment-states" title="Failed">
        <ul className="catalog-attachments" aria-label="Pictures the call answered">
          <SampleAttachment name="chart.png" state={ATTACHMENT_STATE.ERROR} />
          <SampleAttachment name="full-page.png" state={ATTACHMENT_STATE.ERROR} detail="Not kept" />
        </ul>
      </CatalogSection>
      <CatalogSection id="attachment-comments" title="With open comments">
        <CommentedRow />
      </CatalogSection>
      <CatalogSection id="attachment-uploading" title="Going up">
        <UploadingRow />
      </CatalogSection>
      <CatalogSection id="attachment-ref-words" title="Files in a message's words">
        <PicturesInWords />
      </CatalogSection>
      <CatalogSection id="attachment-narrow" title="Narrow column, long names">
        <div className="catalog-narrow">
          <AttachmentRow busy={false} />
        </div>
      </CatalogSection>
    </>
  );
}

export const ATTACHMENTS_EXAMPLE: Example = {
  id: "attachments",
  title: "Attachments",
  Render: Attachments,
};
