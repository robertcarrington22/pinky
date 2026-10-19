// Reading more than the API hands back at once (data/live/sync.ts). The API cuts every
// response at its row cap (Supabase default 1,000), so a big read comes in pages, and a long
// list of ids goes out in chunks. docs/SECURITY.md S-13.

/** Rows per page. Keep it under the project's API row cap (Settings → API → Max rows). */
export const PAGE = 500;
/** Stop after this many pages (100k rows at 500): a guard, never reached by a real map. */
export const MAX_PAGES = 200;

type Answer<T> = { data: T[] | null; error: unknown };

/**
 * Every page, in order: `page(after)` reads the rows after the last one it was given (null
 * for the first page), and a short page is the last. The first error stops it.
 */
export async function readAll<T>(page: (after: T | null) => PromiseLike<Answer<T>>, size = PAGE): Promise<{ data: T[]; error: unknown }> {
  const all: T[] = [];
  let after: T | null = null;
  for (let i = 0; i < MAX_PAGES; i++) {
    const { data, error } = await page(after);
    if (error) return { data: all, error };
    const rows = data ?? [];
    all.push(...rows);
    if (rows.length < size) break;
    after = rows[rows.length - 1];
  }
  return { data: all, error: null };
}

/** Split a list into lists of at most `n`. */
export function chunks<T>(items: T[], n: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += n) out.push(items.slice(i, i + n));
  return out;
}

/** One call per chunk of ids, rows joined; the first error wins. */
export async function readChunks<I, T>(ids: I[], n: number, read: (chunk: I[]) => PromiseLike<Answer<T>>): Promise<{ data: T[]; error: unknown }> {
  const answers = await Promise.all(chunks(ids, n).map(read));
  const failed = answers.find((a) => a.error);
  if (failed) return { data: [], error: failed.error };
  return { data: answers.flatMap((a) => a.data ?? []), error: null };
}
