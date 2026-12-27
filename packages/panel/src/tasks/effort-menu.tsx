import { effortDescription, effortLabel, effortsOf } from "@repo/features/model-effort";
import { type CatalogModel, type ModelChoice, NO_EFFORT } from "@repo/features/models-wire";
import {
  CHIP_LOOK,
  Chip,
  type ChipLook,
  ChipName,
  MENU_DETAIL,
  Menu,
  Tooltip,
  useMenu,
} from "@repo/ui";
import { GaugeIcon } from "@repo/ui/icons";
import { usePhoneRoom } from "../stage-room.js";

const EFFORT_WORD = "Effort";

export function EffortMenu({
  models,
  choice,
  look,
  narrow = false,
  onChoose,
}: {
  models: readonly CatalogModel[] | undefined;
  choice: ModelChoice;
  look: ChipLook;
  narrow?: boolean;
  onChoose: (next: ModelChoice) => void;
}): React.JSX.Element | null {
  const menu = useMenu(true);
  const tight = usePhoneRoom() && look === CHIP_LOOK.TOOLBAR;
  const efforts = effortsOf(models ?? [], choice.model);

  if ([choice.effort, ...efforts].every((effort) => effort === NO_EFFORT)) return null;

  const label = `${EFFORT_WORD}: ${effortLabel(choice.effort)}`;

  return (
    <>
      <Tooltip label={label}>
        <Chip
          look={look}
          iconOnly={narrow}
          chevron={!tight}
          aria-label={label}
          disabled={efforts.length === 0}
          {...menu.trigger()}
        >
          {narrow ? <GaugeIcon aria-hidden="true" /> : null}
          <ChipName>{effortLabel(choice.effort)}</ChipName>
        </Chip>
      </Tooltip>
      {menu.drawn === undefined ? null : (
        <Menu
          label={EFFORT_WORD}
          menu={menu.drawn}
          openOnChecked
          groups={[
            efforts.map((effort) => ({
              label: effortLabel(effort),
              section: EFFORT_WORD,
              detail: effortDescription(effort),
              detailPlace: MENU_DETAIL.WRAPPED,
              checked: effort === choice.effort,
              onSelect: () => onChoose({ ...choice, effort }),
            })),
          ]}
          onClose={menu.close}
        />
      )}
    </>
  );
}
