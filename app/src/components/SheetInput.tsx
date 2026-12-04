// Text input inside the bottom sheet: keeps the sheet and keyboard in sync on device. In Hedvig.
// Outside a bottom sheet (the place card opened over Home) it's a plain text input.
import { BottomSheetTextInput, useBottomSheetInternal } from '@gorhom/bottom-sheet';
import { forwardRef, type ComponentRef } from 'react';
import type { TextInputProps } from 'react-native';

import { TextInput, hedvig } from './Text';

export const SheetInput = forwardRef<ComponentRef<typeof BottomSheetTextInput>, TextInputProps>(function SheetInput({ style, ...rest }, ref) {
  const inSheet = useBottomSheetInternal(true) !== null;
  if (!inSheet) return <TextInput ref={ref as never} {...rest} style={style} />;
  return <BottomSheetTextInput ref={ref} {...rest} style={hedvig(style)} />;
});
