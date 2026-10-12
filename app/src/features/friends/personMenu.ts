// Report or block someone (App Store 1.2), from their page, a follow request or people search.
// Live app only: the demo has no other real people.
import { choose } from '@/components/choose';
import { account, type Reason } from '@/data/live/session';

type Who = { id: string; name: string };

const REASONS: { reason: Reason; label: string }[] = [
  { reason: 'harassment', label: 'Harassing or bullying' },
  { reason: 'offensive', label: 'Offensive name, photo or note' },
  { reason: 'impersonation', label: 'Pretending to be someone' },
  { reason: 'spam', label: 'Spam or ads' },
  { reason: 'other', label: 'Something else' },
];

const ok = (title: string, message?: string) => choose(title, message, [{ label: 'OK', cancel: true }]);

export function confirmBlock(who: Who, after?: () => void) {
  choose(`Block ${who.name}?`, `${who.name} won’t see your map or find you in search, and you won’t see theirs. They aren’t told.`, [
    { label: 'Block', destructive: true, onPress: () => void block(who, after) },
    { label: 'Cancel', cancel: true },
  ]);
}

async function block(who: Who, after?: () => void) {
  const msg = await account.block(who.id);
  if (msg) return ok('Couldn’t block', msg);
  after?.();
}

export function report(who: Who, after?: () => void) {
  choose(`Report ${who.name}`, 'What’s wrong? We review every report within 24 hours.', [
    ...REASONS.map((r) => ({
      label: r.label,
      onPress: async () => {
        const msg = await account.report(who.id, r.reason);
        if (msg) return ok('Couldn’t send the report', msg);
        choose('Thanks for telling us', `We’ll look at it within 24 hours. You can also block ${who.name} so you don’t see each other.`, [
          { label: `Block ${who.name}`, destructive: true, onPress: () => void block(who, after) },
          { label: 'Done', cancel: true },
        ]);
      },
    })),
    { label: 'Cancel', cancel: true },
  ]);
}

/** The ··· menu on a person. */
export function personMenu(who: Who, after?: () => void) {
  choose(who.name, undefined, [
    { label: 'Report', onPress: () => report(who, after) },
    { label: 'Block', destructive: true, onPress: () => confirmBlock(who, after) },
    { label: 'Cancel', cancel: true },
  ]);
}
