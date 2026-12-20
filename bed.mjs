import { size } from "./layout.mjs";

export const defaultBed = Object.freeze({ w: 256, d: 256 });

export function validBed(bed) {
  return [bed?.w, bed?.d].every(
    (value) => Number.isFinite(value) && value >= 1 && value <= 10000,
  );
}

export function bedFit(state, bin, bed = defaultBed) {
  const [width, depth] = size(state, bin);
  if (width <= bed.w && depth <= bed.d) return "fits";
  if (depth <= bed.w && width <= bed.d) return "rotate";
  return "oversize";
}
