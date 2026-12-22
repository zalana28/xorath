export function charge(weightGrams, centsPerKg) {
  return Math.floor(weightGrams / 1000) * centsPerKg;
}
