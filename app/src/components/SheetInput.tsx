// Text input inside the bottom sheet: keeps the sheet and keyboard in sync on device. In Hedvig.
import { BottomSheetTextInput } from '@gorhom/bottom-sheet';
import { forwardRef, type ComponentRef } from 'react';
import type { TextInputProps } from 'react-native';

import { hedvig } from './Text';

export const SheetInput = forwardRef<ComponentRef<typeof BottomSheetTextInput>, TextInputProps>(function SheetInput({ style, ...rest }, ref) {
  return <BottomSheetTextInput ref={ref} {...rest} style={hedvig(style)} />;
});
