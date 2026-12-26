import { ManagerFaceSheet } from "@repo/ui-native";
import { type ComponentProps, useState } from "react";
import { useRecentFaces } from "./recent-faces.js";

type FaceSheetProps = Omit<ComponentProps<typeof ManagerFaceSheet>, "recent">;

export function FaceSheet(props: FaceSheetProps) {
  const [mounted, setMounted] = useState(props.presented);

  if (props.presented && !mounted) setMounted(true);

  if (!mounted) return null;

  return <FaceSheetBody {...props} />;
}

function FaceSheetBody({ onPick, ...sheet }: FaceSheetProps) {
  const { recent, keep } = useRecentFaces();

  return (
    <ManagerFaceSheet
      {...sheet}
      recent={recent}
      onPick={(picked) => {
        keep(picked);
        onPick(picked);
      }}
    />
  );
}
