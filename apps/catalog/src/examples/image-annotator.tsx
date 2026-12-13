import { ImageAnnotator } from "@repo/ui";
import { useState } from "react";
import type { Example } from "../example";
import { CatalogSection } from "../section";

const SAMPLE_SVG = encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="800" height="480" viewBox="0 0 800 480">' +
    '<rect width="800" height="480" fill="#18181b"/>' +
    '<rect x="32" y="28" width="736" height="56" rx="10" fill="#27272a"/>' +
    '<rect x="52" y="46" width="160" height="20" rx="6" fill="#3f3f46"/>' +
    '<rect x="650" y="42" width="96" height="28" rx="8" fill="#ff9900"/>' +
    '<rect x="32" y="108" width="220" height="340" rx="10" fill="#27272a"/>' +
    '<rect x="276" y="108" width="492" height="160" rx="10" fill="#27272a"/>' +
    '<rect x="276" y="288" width="492" height="160" rx="10" fill="#27272a"/>' +
    "</svg>",
);

const SAMPLE_IMAGE = `data:image/svg+xml;charset=utf-8,${SAMPLE_SVG}`;

const INITIAL_BOXES = [{ id: "box-1", x: 0.78, y: 0.06, width: 0.17, height: 0.12 }] as const;

function ImageAnnotatorExample(): React.JSX.Element {
  const [sent, setSent] = useState<string>("");

  return (
    <CatalogSection id="image-annotator-default" title="Drag to box and add a note">
      <div className="flex h-96 flex-col border border-border">
        <ImageAnnotator
          src={SAMPLE_IMAGE}
          alt="Sample UI screenshot"
          initialBoxes={INITIAL_BOXES}
          initialNote="Make this button slightly smaller"
          onSend={(result) => {
            setSent(`Sent ${String(result.boxes.length)} box(es): ${result.note}`);
          }}
        />
      </div>
      {sent === "" ? null : <p className="mt-ui-8 text-caption text-muted-foreground">{sent}</p>}
    </CatalogSection>
  );
}

export const IMAGE_ANNOTATOR_EXAMPLE: Example = {
  id: "image-annotator",
  title: "Image annotator",
  Render: ImageAnnotatorExample,
};
