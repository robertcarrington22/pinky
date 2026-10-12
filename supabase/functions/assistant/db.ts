// The two things the function needs from Supabase, over fetch (no supabase-js; see claude.ts
// for why): calling a database function as the service role, and checking a user's token.

export type Result<T> = { data: T | null; error: { message: string } | null };

export function database(url: string, serviceKey: string) {
  // Legacy service_role keys are JWTs and go in Authorization too; new sb_secret_ keys don't.
  const headers: Record<string, string> = { apikey: serviceKey, "Content-Type": "application/json" };
  if (!serviceKey.startsWith("sb_")) headers.Authorization = `Bearer ${serviceKey}`;

  return {
    /** A Postgres function through PostgREST, like supabase-js's db.rpc. */
    async rpc<T = unknown>(fn: string, args: Record<string, unknown> = {}): Promise<Result<T>> {
      try {
        const res = await fetch(`${url}/rest/v1/rpc/${fn}`, { method: "POST", headers, body: JSON.stringify(args), signal: AbortSignal.timeout(20_000) });
        const text = await res.text();
        if (!res.ok) return { data: null, error: { message: `${fn}: ${res.status} ${text.slice(0, 200)}` } };
        return { data: (text ? JSON.parse(text) : null) as T, error: null };
      } catch (e) {
        return { data: null, error: { message: `${fn}: ${e instanceof Error ? e.message : String(e)}` } };
      }
    },
    /** Rows from a table through PostgREST (service role), e.g. select("place_facts", "key=in.(a,b)&select=key,checked_on"). */
    async select<T = unknown>(table: string, query: string): Promise<Result<T[]>> {
      try {
        const res = await fetch(`${url}/rest/v1/${table}?${query}`, { headers, signal: AbortSignal.timeout(15_000) });
        if (!res.ok) return { data: null, error: { message: `${table}: ${res.status} ${(await res.text()).slice(0, 200)}` } };
        return { data: (await res.json()) as T[], error: null };
      } catch (e) {
        return { data: null, error: { message: `${table}: ${e instanceof Error ? e.message : String(e)}` } };
      }
    },
    /** The signed-in user behind an access token, or null. */
    async user(token: string): Promise<{ id: string } | null> {
      if (!token) return null;
      try {
        const res = await fetch(`${url}/auth/v1/user`, { headers: { apikey: serviceKey, Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(10_000) });
        if (!res.ok) return null;
        const u = (await res.json()) as { id?: string };
        return u.id ? { id: u.id } : null;
      } catch {
        return null;
      }
    },
  };
}
