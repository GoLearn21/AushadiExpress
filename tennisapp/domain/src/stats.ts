/** How sure we can be of a rate from the sample behind it. */
const Z95 = 1.959964;

/** Wilson's 95% score interval: honest for small samples and for rates near 0 or 1, where the usual one is not. */
export function wilson(k: number, n: number): { rate: number; low: number; high: number } {
  if (!(n > 0 && k >= 0 && k <= n)) throw new Error("not a rate");
  const rate = k / n, z2 = Z95 * Z95, middle = rate + z2 / (2 * n), half = Z95 * Math.sqrt((rate * (1 - rate) + z2 / (4 * n)) / n), over = 1 + z2 / n;
  // Rounding would otherwise leave none of twenty a hair away from zero.
  return { rate, low: k === 0 ? 0 : (middle - half) / over, high: k === n ? 1 : (middle + half) / over };
}
