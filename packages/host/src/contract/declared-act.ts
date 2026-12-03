import { type AnyContractProcedure, defineMeta } from "@orpc/contract";
import type { Act } from "@repo/sync";
import { Schema as EffectSchema, Option } from "effect";
import { actProcedure, exactInput } from "./base.js";
import { type ActUse, PORT_ACT_KIND, PORT_ACT_USE } from "./kinds.js";

const [panelOnlyMeta, panelOnlyOf] = defineMeta("panelOnly", (incoming: true) => incoming);

export { panelOnlyMeta, panelOnlyOf };

type PortActName = keyof typeof PORT_ACT_KIND;

export interface HostActSpec<
  Input,
  InputEncoded,
  Output,
  OutputEncoded,
  Door extends Act,
  ByHand extends boolean,
> {
  readonly input: EffectSchema.Codec<Input, InputEncoded>;
  readonly output: EffectSchema.Codec<Output, OutputEncoded>;
  readonly refusal: string;
  readonly panelOnly: boolean;
  readonly door: Door;
  readonly unanswered?: NoInfer<Output>;
  readonly byHand?: ByHand;
  readonly portOutput?: never;
}

export interface HandActSpec<
  Input,
  InputEncoded,
  Output,
  OutputEncoded,
  Door extends Act,
  PortOutput,
  PortOutputEncoded,
> extends Omit<
    HostActSpec<Input, InputEncoded, Output, OutputEncoded, Door, true>,
    "byHand" | "portOutput"
  > {
  readonly byHand: true;
  readonly portOutput?: EffectSchema.Codec<PortOutput, PortOutputEncoded>;
}

function procedureOf<Input, InputEncoded, PortOutput, PortOutputEncoded>(
  spec: {
    readonly input: EffectSchema.Codec<Input, InputEncoded>;
    readonly refusal: string;
    readonly panelOnly: boolean;
  },
  portOutput: EffectSchema.Codec<PortOutput, PortOutputEncoded>,
) {
  const refusing = actProcedure(spec.refusal);
  const marked = spec.panelOnly ? refusing.meta(panelOnlyMeta(true)) : refusing;

  return marked.input(exactInput(spec.input)).output(EffectSchema.flip(portOutput));
}

export interface HostActDeclaration<
  Input,
  InputEncoded,
  Output,
  OutputEncoded,
  Door extends Act,
  ByHand extends boolean,
  PortOutput = Output,
  PortOutputEncoded = OutputEncoded,
> {
  readonly input: EffectSchema.Codec<Input, InputEncoded>;
  readonly output: EffectSchema.Codec<Output, OutputEncoded>;
  readonly refusal: string;
  readonly panelOnly: boolean;
  readonly door: Door;
  readonly unanswered: Option.Option<Output>;
  readonly byHand: ByHand;
  readonly procedure: ReturnType<
    typeof procedureOf<Input, InputEncoded, PortOutput, PortOutputEncoded>
  >;
}

export interface AnyHostActDeclaration {
  readonly input: EffectSchema.Top;
  readonly output: EffectSchema.Top;
  readonly refusal: string;
  readonly panelOnly: boolean;
  readonly door: Act;
  readonly unanswered: Option.Option<unknown>;
  readonly byHand: boolean;
  readonly procedure: AnyContractProcedure;
}

type HostAct<Name extends PortActName, Declaration extends AnyHostActDeclaration> = Declaration & {
  readonly name: Name;
  readonly kind: (typeof PORT_ACT_KIND)[Name];
  readonly use: (typeof PORT_ACT_USE)[Name];
};

export type AnyHostAct = HostAct<PortActName, AnyHostActDeclaration>;

export type ActInput<Declaration extends AnyHostActDeclaration> = Declaration["input"]["Type"];

export type ActOutput<Declaration extends AnyHostActDeclaration> = Declaration["output"]["Type"];

type NamedActs<Declarations extends { readonly [Name in PortActName]?: AnyHostActDeclaration }> = {
  readonly [Name in keyof Declarations & PortActName]: HostAct<
    Name,
    NonNullable<Declarations[Name]>
  >;
};

type ActsContract<Acts extends Readonly<Record<string, AnyHostAct>>> = {
  readonly [Name in keyof Acts as Acts[Name]["kind"]]: Acts[Name]["procedure"];
};

export function hostAct<
  Input,
  InputEncoded,
  Output,
  OutputEncoded,
  const Door extends Act,
  PortOutput = Output,
  PortOutputEncoded = OutputEncoded,
>(
  spec: HandActSpec<
    Input,
    InputEncoded,
    Output,
    OutputEncoded,
    Door,
    PortOutput,
    PortOutputEncoded
  >,
): HostActDeclaration<
  Input,
  InputEncoded,
  Output,
  OutputEncoded,
  Door,
  true,
  PortOutput,
  PortOutputEncoded
>;
export function hostAct<
  Input,
  InputEncoded,
  Output,
  OutputEncoded,
  const Door extends Act,
  const ByHand extends boolean = false,
>(
  spec: HostActSpec<Input, InputEncoded, Output, OutputEncoded, Door, ByHand>,
): HostActDeclaration<Input, InputEncoded, Output, OutputEncoded, Door, ByHand>;
export function hostAct<
  Input,
  InputEncoded,
  Output,
  OutputEncoded,
  Door extends Act,
  PortOutput,
  PortOutputEncoded,
>(
  spec:
    | HostActSpec<Input, InputEncoded, Output, OutputEncoded, Door, boolean>
    | HandActSpec<Input, InputEncoded, Output, OutputEncoded, Door, PortOutput, PortOutputEncoded>,
): HostActDeclaration<
  Input,
  InputEncoded,
  Output,
  OutputEncoded,
  Door,
  boolean,
  PortOutput | Output,
  PortOutputEncoded | OutputEncoded
> {
  return {
    input: spec.input,
    output: spec.output,
    refusal: spec.refusal,
    panelOnly: spec.panelOnly,
    door: spec.door,
    unanswered: "unanswered" in spec ? Option.some(spec.unanswered) : Option.none(),
    byHand: spec.byHand ?? false,
    procedure: procedureOf<
      Input,
      InputEncoded,
      PortOutput | Output,
      PortOutputEncoded | OutputEncoded
    >(spec, spec.portOutput ?? spec.output),
  };
}

export function declaredActs<
  const Declarations extends { readonly [Name in PortActName]?: AnyHostActDeclaration },
>(declarations: Declarations): NamedActs<Declarations> {
  const named: Record<string, AnyHostAct> = {};

  for (const [name, declaration] of Object.entries(declarations)) {
    // SAFETY: the declarations' keys are port act names, by their type.
    const key = name as PortActName;
    const use: ActUse = PORT_ACT_USE[key];
    named[name] = { ...declaration, name: key, kind: PORT_ACT_KIND[key], use };
  }

  // SAFETY: the loop above named every declaration under its own key.
  return named as NamedActs<Declarations>;
}

export function contractOf<const Acts extends Readonly<Record<string, AnyHostAct>>>(
  acts: Acts,
): ActsContract<Acts> {
  const procedures = Object.fromEntries(
    Object.values(acts).map((act) => [act.kind, act.procedure]),
  );

  // SAFETY: each procedure is keyed by its own act's kind, as the type maps it.
  return procedures as ActsContract<Acts>;
}
