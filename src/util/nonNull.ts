// Drop null/undefined with a type guard so `(T | null)[]` narrows to `T[]`, without
// repeating the `(x): x is T => x !== null` boilerplate at each call site. Common for
// message_targets.message_id, which is nullable in the schema but non-null in practice
// after an inner join.
export function nonNull<T>(arr: readonly (T | null | undefined)[]): T[] {
  return arr.filter((x): x is T => x !== null && x !== undefined);
}
