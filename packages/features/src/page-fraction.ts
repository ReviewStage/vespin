import { Schema as EffectSchema } from "effect";

export const pageFractionSchema = EffectSchema.Finite.check(
  EffectSchema.isBetween({ minimum: 0, maximum: 1 }),
);

export const PAGE_FRACTION_SCRIPT = `const fractionOf = (element) => {
    const tall = Math.max(1, document.documentElement.scrollHeight);
    const top = element.getBoundingClientRect().top + scrollY;
    return Math.round(Math.min(1, Math.max(0, top / tall)) * 1000) / 1000;
  };`;
