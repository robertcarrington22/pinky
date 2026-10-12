// Web preview: photos are data URLs.
export async function photoBytes(stored: string): Promise<Uint8Array | null> {
  try {
    if (!stored.startsWith('data:')) return null;
    const res = await fetch(stored);
    return new Uint8Array(await res.arrayBuffer());
  } catch {
    return null;
  }
}
