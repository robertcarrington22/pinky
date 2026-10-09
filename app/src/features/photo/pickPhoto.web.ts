// Web preview: pick a file, crop-free, resized to 1080 px and kept as a data URL (the
// mock store lives in localStorage, so it has to be small).
export async function pickPhoto(): Promise<string | null> {
  const [Picker, Manip] = await Promise.all([import('expo-image-picker'), import('expo-image-manipulator')]);
  const res = await Picker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 1 });
  if (res.canceled || !res.assets[0]) return null;
  const ctx = Manip.ImageManipulator.manipulate(res.assets[0].uri);
  if ((res.assets[0].width ?? 0) > 1080) ctx.resize({ width: 1080 });
  const image = await ctx.renderAsync();
  const out = await image.saveAsync({ compress: 0.7, format: Manip.SaveFormat.JPEG, base64: true });
  return out.base64 ? `data:image/jpeg;base64,${out.base64}` : out.uri;
}
