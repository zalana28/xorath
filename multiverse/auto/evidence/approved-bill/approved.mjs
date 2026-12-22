export function price(cents, discountPercent) {
  return Math.round((cents * (100 - discountPercent)) / 100);
}
