// Links the system hands Pinky before the router sees them. The share sheet's extension
// (expo-share-intent) opens Pinky with pinky://dataUrl=... (its first scheme), which isn't a screen: send it to the
// Save screen (app/save.tsx), which reads what was shared. Everything else passes through.
export function redirectSystemPath({ path }: { path: string; initial: boolean }): string {
  if (path.includes('dataUrl=')) return '/save';
  return path;
}
