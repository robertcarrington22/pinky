// Counts in sentences: "1 place", "3 places", "1 neighborhood in common".
export function count(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}
