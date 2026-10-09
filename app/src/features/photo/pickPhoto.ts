// A photo for a visit (your meal, the room, the view): take one or pick one, cropped to
// 4:5, resized to 1440 px and kept in the app's own documents folder so it outlives the
// picker's temp file. Photos stay on the phone and are private like the words they sit
// with. Loaded lazily: an older build without the camera module says so instead of crashing.
import { ActionSheetIOS, Alert, Platform } from 'react-native';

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

export async function pickPhoto(): Promise<string | null> {
  let Picker: typeof import('expo-image-picker');
  let Manip: typeof import('expo-image-manipulator');
  let Fs: typeof import('expo-file-system');
  try {
    [Picker, Manip, Fs] = await Promise.all([import('expo-image-picker'), import('expo-image-manipulator'), import('expo-file-system')]);
  } catch {
    Alert.alert('Update Places to add photos', 'This version can’t reach the camera yet. The next update can.');
    return null;
  }

  const source = await chooseSource();
  if (!source) return null;
  if (source === 'camera') {
    const perm = await Picker.requestCameraPermissionsAsync();
    if (!perm.granted) {
      Alert.alert('Camera is off for Places', 'Turn it on in Settings to take a photo here.');
      return null;
    }
  }
  const options = { mediaTypes: ['images'] as const, allowsEditing: true, aspect: [4, 5] as [number, number], quality: 1 };
  const res = source === 'camera' ? await Picker.launchCameraAsync({ ...options, mediaTypes: ['images'] }) : await Picker.launchImageLibraryAsync({ ...options, mediaTypes: ['images'] });
  if (res.canceled || !res.assets[0]) return null;

  const ctx = Manip.ImageManipulator.manipulate(res.assets[0].uri);
  if ((res.assets[0].width ?? 0) > 1440) ctx.resize({ width: 1440 });
  const image = await ctx.renderAsync();
  const out = await image.saveAsync({ compress: 0.75, format: Manip.SaveFormat.JPEG });

  const dir = new Fs.Directory(Fs.Paths.document, 'photos');
  if (!dir.exists) dir.create({ idempotent: true });
  const dest = new Fs.File(dir, `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}.jpg`);
  await new Fs.File(out.uri).copy(dest);
  return dest.uri;
}
