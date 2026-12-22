export function fee(amount) {
  return Math.trunc((amount + 99) / 100);
}
