// Web preview: pick a file, cropped 4:5, resized to 1080 px and kept as a data URL (the
// mock store lives in localStorage, so it has to be small). `square`: a 512 px profile picture.
import { centerCrop } from '@/lib/photo';

export async function pickPhoto({ square = false }: { square?: boolean } = {}): Promise<string | null> {
  const max = square ? 512 : 1080;
  const [Picker, Manip] = await Promise.all([import('expo-image-picker'), import('expo-image-manipulator')]);
  const res = await Picker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 1 });
  if (res.canceled || !res.assets[0]) return null;
  const asset = res.assets[0];
  const ctx = Manip.ImageManipulator.manipulate(asset.uri);
  const crop = asset.width && asset.height ? centerCrop(asset.width, asset.height, square ? 1 : 4 / 5) : null;
  if (crop) ctx.crop(crop);
  if ((crop?.width ?? asset.width ?? 0) > max) ctx.resize({ width: max });
  const image = await ctx.renderAsync();
  const out = await image.saveAsync({ compress: 0.7, format: Manip.SaveFormat.JPEG, base64: true });
  return out.base64 ? `data:image/jpeg;base64,${out.base64}` : out.uri;
}
