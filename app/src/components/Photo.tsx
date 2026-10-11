// A visit's photo: soft corners, 4:5 like the crop, and a hairline so pale food photos
// still have an edge on paper. `size` is the width; the height follows the 4:5 crop.
import { Image, Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { Icon } from '@/components/Glyph';
import { photoUri } from '@/features/photo/photoUri';
import { radius, usePalette } from '@/theme';

export function Photo({ uri, size, style, onRemove }: { uri: string; size?: number; style?: StyleProp<ViewStyle>; onRemove?: () => void }) {
  const p = usePalette();
  const box = size ? { width: size, height: Math.round(size * 1.25), borderRadius: size < 80 ? 10 : 12 } : { width: '100%' as const, aspectRatio: 4 / 5, borderRadius: radius.md };
  return (
    <View style={style}>
      <Image source={{ uri: photoUri(uri) }} style={[styles.image, box, { borderColor: p.hairline, backgroundColor: p.fill }]} resizeMode="cover" accessibilityIgnoresInvertColors />
      {onRemove && (
        <Pressable onPress={onRemove} hitSlop={10} accessibilityLabel="Remove photo" style={[styles.remove, { backgroundColor: p.ink }]}>
          <Icon name="close" size={13} color={p.bg} />
        </Pressable>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  image: { borderWidth: StyleSheet.hairlineWidth },
  remove: { position: 'absolute', top: -6, right: -6, width: 22, height: 22, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
});
