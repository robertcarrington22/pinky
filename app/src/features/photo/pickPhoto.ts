// A photo for a visit (your meal, the room, the view): take one or pick one, cropped to
// 4:5 (lib/photo), resized to 1440 px and kept in the app's own documents folder so it
// outlives the picker's temp file. Returns its path inside that folder ("photos/x.jpg"),
// which survives app updates; features/photo/photoUri turns it back into a file URL. Photos
// stay on the phone and are private like the words they sit with. `square` is for a profile
// picture: cropped square and smaller (640 px). Loaded lazily: an older build without the camera module says so instead of crashing.
import { ActionSheetIOS, Alert, Platform } from 'react-native';

import { PHOTO_DIR, centerCrop } from '@/lib/photo';

type Source = 'camera' | 'library';

function chooseSource(): Promise<Source | null> {
  return new Promise((resolve) => {
    if (Platform.OS === 'ios') {
      ActionSheetIOS.showActionSheetWithOptions({ options: ['Take photo', 'Choose from library', 'Cancel'], cancelButtonIndex: 2 }, (i) =>
        resolve(i === 0 ? 'camera' : i === 1 ? 'library' : null),
      );
      return;
    }
    Alert.alert('Add a photo', undefined, [
      { text: 'Take photo', onPress: () => resolve('camera') },
      { text: 'Choose from library', onPress: () => resolve('library') },
      { text: 'Cancel', style: 'cancel', onPress: () => resolve(null) },
    ]);
  });
}

export async function pickPhoto({ square = false }: { square?: boolean } = {}): Promise<string | null> {
  let Picker: typeof import('expo-image-picker');
  let Manip: typeof import('expo-image-manipulator');
  let Fs: typeof import('expo-file-system');
  try {
    [Picker, Manip, Fs] = await Promise.all([import('expo-image-picker'), import('expo-image-manipulator'), import('expo-file-system')]);
  } catch {
    Alert.alert('Update Pinky to add photos', 'This version can’t reach the camera yet. The next update can.');
    return null;
  }

  const source = await chooseSource();
  if (!source) return null;
  if (source === 'camera') {
    const perm = await Picker.requestCameraPermissionsAsync();
    if (!perm.granted) {
      Alert.alert('Camera is off for Pinky', 'Turn it on in Settings to take a photo here.');
      return null;
    }
  }
  // No system crop: on iOS it's always square. We crop ourselves below.
  const options = { mediaTypes: ['images'] as ('images')[], quality: 1 };
  const res = source === 'camera' ? await Picker.launchCameraAsync(options) : await Picker.launchImageLibraryAsync(options);
  if (res.canceled || !res.assets[0]) return null;

  const asset = res.assets[0];
  return storePhoto(asset.uri, asset.width, asset.height, { square }, Manip, Fs);
}

/**
 * Keep a photo in the app's own folder, cropped to 4:5 (or square) and resized, the way every
 * photo in Pinky is kept. Re-encoding drops the file's metadata, GPS included. Returns its path
 * ("photos/x.jpg"). Also used for a photo from your camera roll (features/photos).
 */
export async function storePhoto(
  uri: string,
  width: number | undefined,
  height: number | undefined,
  { square = false }: { square?: boolean } = {},
  Manip?: typeof import('expo-image-manipulator'),
  Fs?: typeof import('expo-file-system'),
): Promise<string> {
  Manip ??= await import('expo-image-manipulator');
  Fs ??= await import('expo-file-system');
  const ratio = square ? 1 : 4 / 5;
  const max = square ? 640 : 1440;
  const ctx = Manip.ImageManipulator.manipulate(uri);
  const crop = width && height ? centerCrop(width, height, ratio) : null;
  if (crop) ctx.crop(crop);
  if ((crop?.width ?? width ?? 0) > max) ctx.resize({ width: max });
  const image = await ctx.renderAsync();
  const out = await image.saveAsync({ compress: 0.75, format: Manip.SaveFormat.JPEG });

  const dir = new Fs.Directory(Fs.Paths.document, PHOTO_DIR);
  if (!dir.exists) dir.create({ idempotent: true });
  const name = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}.jpg`;
  await new Fs.File(out.uri).copy(new Fs.File(dir, name));
  return `${PHOTO_DIR}/${name}`;
}
