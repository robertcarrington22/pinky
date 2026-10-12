// The bytes of a photo saved on this phone ("photos/x.jpg" in the app's documents), for upload.
import { File, Paths } from 'expo-file-system';

import { isStoredPhoto } from '@/lib/photo';

export async function photoBytes(stored: string): Promise<Uint8Array | null> {
  try {
    if (!isStoredPhoto(stored)) return null;
    const f = new File(Paths.document, stored);
    if (!f.exists) return null;
    return await f.bytes();
  } catch {
    return null;
  }
}
