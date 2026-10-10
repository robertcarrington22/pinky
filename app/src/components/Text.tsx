// Text and TextInput in Hedvig Letters Sans by default. Hedvig has a single weight, so a
// fontWeight on Hedvig text is dropped rather than faked: hierarchy comes from size,
// ink and the serif (fonts.display), never from bold. Import these instead of
// react-native's.
import { forwardRef } from 'react';
import { Platform, Text as RNText, TextInput as RNTextInput, StyleSheet, type StyleProp, type TextInputProps, type TextProps, type TextStyle } from 'react-native';

import { fonts } from '@/theme';

export function hedvig(style: StyleProp<TextStyle>): TextStyle {
  const flat: TextStyle = StyleSheet.flatten([fonts.ui as TextStyle, style]) ?? {};
  if (typeof flat.fontFamily === 'string' && flat.fontFamily.startsWith('Hedvig')) {
    const { fontWeight: _drop, ...rest } = flat;
    return rest;
  }
  return flat;
}

export const Text = forwardRef<RNText, TextProps>(function Text({ style, ...rest }, ref) {
  return <RNText ref={ref} {...rest} style={hedvig(style)} />;
});

export const TextInput = forwardRef<RNTextInput, TextInputProps>(function TextInput({ style, ...rest }, ref) {
  return <RNTextInput ref={ref} {...rest} style={[hedvig(style), Platform.OS === 'web' && ({ outlineStyle: 'none' } as unknown as TextStyle)]} />;
});
