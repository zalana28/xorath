export function charge(weightGrams, centsPerKg) {
  return Math.ceil(weightGrams / 1000) * (centsPerKg);
}
