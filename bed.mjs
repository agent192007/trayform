import { size } from "./layout.mjs";

export const defaultBed = Object.freeze({ w: 256, d: 256 });
export const minBedSide = 1;
export const maxBedSide = 10000;

export function validBed(bed) {
  return [bed?.w, bed?.d].every(
    (value) => Number.isFinite(value) && value >= minBedSide && value <= maxBedSide,
  );
}

export function bedFit(state, bin, bed = defaultBed) {
  const [width, depth] = size(state, bin);
  if (width <= bed.w && depth <= bed.d) return "fits";
  if (depth <= bed.w && width <= bed.d) return "rotate";
  return "oversize";
}
