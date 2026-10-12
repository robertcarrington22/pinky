// Web preview only: react-native-web's Alert does nothing, so the browser's own dialogs stand in.
// Just OK: an alert. One action: a confirm. Several: a numbered prompt.
import type { Choice } from './choose';

export type { Choice } from './choose';

export function choose(title: string, message: string | undefined, choices: Choice[]) {
  const actions = choices.filter((c) => !c.cancel);
  const text = [title, message].filter(Boolean).join('\n\n');
  if (actions.length === 0) {
    window.alert(text);
    return;
  }
  if (actions.length === 1) {
    if (window.confirm(`${text}\n\nOK: ${actions[0].label}`)) actions[0].onPress?.();
    return;
  }
  const picked = window.prompt(`${text}\n\n${actions.map((c, i) => `${i + 1}. ${c.label}`).join('\n')}`);
  const n = Number(picked);
  if (Number.isInteger(n) && n >= 1 && n <= actions.length) actions[n - 1].onPress?.();
}
