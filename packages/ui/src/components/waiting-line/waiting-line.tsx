import { ThinkingLoader } from "../thinking-loader/thinking-loader.js";

export function WaitingLine({
  quiet = false,
  children,
}: {
  quiet?: boolean | undefined;
  children: string;
}): React.JSX.Element {
  return (
    <div className="ui-waiting-line flex min-w-0" role="status">
      <ThinkingLoader phases={[children]} variant={quiet ? "pill" : "plain"} />
    </div>
  );
}
