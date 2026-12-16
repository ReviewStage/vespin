export function DropOverlay({
  over,
  title,
  detail,
}: {
  over: boolean;
  title: string;
  detail?: string | undefined;
}): React.JSX.Element | null {
  if (!over) return null;

  return (
    <div className="ui-drop-overlay" aria-hidden="true">
      <span className="ui-drop-overlay-title">{title}</span>
      {detail === undefined ? null : <span className="ui-drop-overlay-detail">{detail}</span>}
    </div>
  );
}
