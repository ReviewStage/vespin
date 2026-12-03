import { readingWords } from "@repo/features/words";
import { ACT_KIND } from "@repo/host/acts";
import { HOST_CAPABILITY } from "@repo/settings";
import { RESOURCE_SORT, type ResourceFact, type ResourceSort, ResourcesPopover } from "@repo/ui";
import { queryOptions, useQuery } from "@tanstack/react-query";
import { Duration } from "effect";
import { useMemo, useState } from "react";
import { askAct } from "../act.js";
import { copyThroughShell } from "../copy-feedback.js";
import { QUERY_ROOT } from "../query-keys.js";
import { appStateQuery, selectCapability } from "../use-app-state.js";
import { macResourcesView } from "./mac-resources-view.js";

const WORDS = {
  TITLE: "Resources",
  CPU: "CPU",
  MEMORY: "Memory",
  NAME: "Name",
  MEM: "Mem",
  READING: readingWords("this Mac's processes"),
  COPY_WHAT: "processes",
} as const;

const READ_EVERY = Duration.seconds(2);

function macResourcesQuery(open: boolean) {
  return queryOptions({
    queryKey: [QUERY_ROOT.MAC_RESOURCES],
    queryFn: () => askAct(ACT_KIND.MAC_RESOURCES_READ),
    enabled: open,
    refetchInterval: open ? Duration.toMillis(READ_EVERY) : false,
    retry: false,
  });
}

function MacResources(): React.JSX.Element {
  const [open, setOpen] = useState(false);
  const [sort, setSort] = useState<ResourceSort>(RESOURCE_SORT.MEMORY);
  const { data } = useQuery(macResourcesQuery(open));

  const view = useMemo(
    () => (data === undefined ? undefined : macResourcesView(data.processes, sort)),
    [data, sort],
  );

  const facts: readonly ResourceFact[] = [
    { label: WORDS.CPU, value: view?.cpu ?? "—" },
    { label: WORDS.MEMORY, value: view?.memory ?? "—" },
  ];

  return (
    <ResourcesPopover
      label={WORDS.TITLE}
      open={open}
      onOpenChange={setOpen}
      facts={facts}
      headings={{ name: WORDS.NAME, cpu: WORDS.CPU, memory: WORDS.MEM }}
      sort={sort}
      onSort={setSort}
      rows={view?.rows}
      empty={WORDS.READING}
      copy={{ text: view?.text ?? "", what: WORDS.COPY_WHAT, run: copyThroughShell }}
    />
  );
}

export function MacResourcesButton(): React.JSX.Element | null {
  const desktop =
    useQuery({ ...appStateQuery, select: selectCapability(HOST_CAPABILITY.DESKTOP_APP) }).data ===
    true;

  return desktop ? <MacResources /> : null;
}
