// Web preview: BottomSheetTextInput relies on TextInput.State, which
// react-native-web doesn't implement, so use a plain TextInput (no focus ring).
import { forwardRef } from 'react';
import { TextInput, type TextInputProps } from 'react-native';

import { hedvig } from './Text';

// Focusing an input the sheet clips makes the browser scroll the sheet's overflow-hidden
// container to show it, which slides the whole sheet up and leaves the Save bar floating
// over the note. Undo that scroll; the sheet decides where it sits.
function unscroll(el: Element | null) {
  for (let e = el; e; e = e.parentElement) {
    if (e.scrollTop && getComputedStyle(e).overflowY === 'hidden') e.scrollTop = 0;
  }
}

export const SheetInput = forwardRef<TextInput, TextInputProps>(function SheetInput({ style, onFocus, ...rest }, ref) {
  return (
    <TextInput
      ref={ref}
      {...rest}
      onFocus={(e) => {
        const el = e.target as unknown as Element;
        unscroll(el);
        requestAnimationFrame(() => unscroll(el));
        onFocus?.(e);
      }}
      style={[hedvig(style), { outlineStyle: 'none' } as object]}
    />
  );
});
