export function price(cents, discountPercent) {
  return Math.round(cents * (1 - discountPercent));
}
