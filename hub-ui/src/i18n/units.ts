// A large count in a few letters, in the units a language counts in — for the dictionaries, where there is no room for the whole number.

/** 200000 → "20만" · "200K". Below ten thousand as it is. What does not fit is left away and never rounded up: nobody has more than it says. */
export function inUnits(n: number, ...units: [size: number, word: string][]): string {
  const unit = n < 10_000 ? undefined : units.find(([size]) => n >= size);
  if (!unit) return `${n}`;
  const [size, word] = unit;
  const tenths = Math.floor(n / (size / 10));
  // one digit behind the point, as long as there are no more than two in front of it
  return `${tenths < 1000 ? tenths / 10 : Math.floor(tenths / 10)}${word}`;
}
