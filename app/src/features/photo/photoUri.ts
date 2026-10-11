// Where a stored photo lives on this phone right now ("photos/x.jpg" -> file:///…/Documents/photos/x.jpg).
import { File, Paths } from 'expo-file-system';

import { isStoredPhoto } from '@/lib/photo';

export function photoUri(stored: string): string {
  return isStoredPhoto(stored) ? new File(Paths.document, stored).uri : stored;
}
