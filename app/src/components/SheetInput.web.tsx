// Web preview: BottomSheetTextInput relies on TextInput.State, which
// react-native-web doesn't implement, so use a plain TextInput (no focus ring).
import { forwardRef } from 'react';
import { TextInput, type TextInputProps } from 'react-native';

import { hedvig } from './Text';

export const SheetInput = forwardRef<TextInput, TextInputProps>(function SheetInput({ style, ...rest }, ref) {
  return <TextInput ref={ref} {...rest} style={[hedvig(style), { outlineStyle: 'none' } as object]} />;
});
