// Sign in (live app only). One tap with Apple on iPhone, or an email and a password (iPhone
// suggests a strong one and fills it next time). Forgot it: a 6-digit code by email sets a new one. A new
// account then picks a name, a handle friends can find, a picture and a color, and roughly
// when they moved here ("Four months here" on Home). Then first run (app/welcome.tsx) takes over.
import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Linking, Platform, Pressable, ScrollView, StyleSheet, type TextInput as RNTextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Logo } from '@/components/Logo';
import { SwipeBack } from '@/features/sheet/SwipeBack';
import { Avatar } from '@/components/Avatar';
import { ColorSwatches } from '@/components/ColorSwatches';
import { Text, TextInput } from '@/components/Text';
import { ACCOUNT_EXISTS, MIN_PASSWORD, account, useSession } from '@/data/live/session';
import { setMyPhone } from '@/data/live/contacts';
import { normalizePhone } from '@/lib/contacts';
import { LINKS } from '@/data/links';
import { pickPhoto } from '@/features/photo/pickPhoto';
import { fonts, radius, usePalette } from '@/theme';

type Step = 'start' | 'reset' | 'profile';
type Mode = 'signUp' | 'signIn';

// Loaded only on iPhone: the official button Apple requires for "Sign in with Apple".
// eslint-disable-next-line @typescript-eslint/no-require-imports
const Apple: typeof import('expo-apple-authentication') | null = Platform.OS === 'ios' ? require('expo-apple-authentication') : null;

const MOVED = [
  { label: 'This month', months: 0 },
  { label: 'A few months ago', months: 3 },
  { label: 'About a year ago', months: 12 },
  { label: 'Longer', months: 36 },
];

function monthsAgo(n: number): string {
  const d = new Date();
  d.setDate(1);
  d.setMonth(d.getMonth() - n);
  return d.toISOString().slice(0, 10);
}

/** "Jess Park" -> "jesspark": lowercase letters, digits, dots, underscores; 2–24 long. */
export function handleFrom(name: string): string {
  return name
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9._]/g, '')
    .slice(0, 24);
}
const validHandle = (h: string) => /^[a-z0-9._]{2,24}$/.test(h);
const validEmail = (e: string) => /^\S+@\S+\.\S+$/.test(e.trim());

export default function SignIn() {
  const p = usePalette();
  const insets = useSafeAreaInsets();
  const session = useSession();
  const [step, setStep] = useState<Step>('start');
  const [mode, setMode] = useState<Mode>('signUp');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const passwordRef = useRef<RNTextInput>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [name, setName] = useState('');
  const [handle, setHandle] = useState('');
  const [handleEdited, setHandleEdited] = useState(false);
  // Stone: a middle tone, until they pick.
  const [color, setColor] = useState(3);
  const [moved, setMoved] = useState<number | null>(null);
  const [photo, setPhoto] = useState<string | null>(null);
  // Optional: so friends who have your number find you from their contacts (data/live/contacts).
  const [phone, setPhone] = useState('');

  // Ready -> into the app. Signed in without a profile -> the profile step.
  useEffect(() => {
    if (session.status === 'ready') router.replace('/home');
  }, [session.status]);
  const shownStep: Step = session.status === 'needsProfile' ? 'profile' : step;
  // Apple shares your name the first time; the handle follows the name until you edit it.
  const nameShown = name || session.suggestedName;
  const handleShown = handleEdited ? handle : handleFrom(nameShown);

  const run = async (fn: () => Promise<string | null>) => {
    setBusy(true);
    setError(null);
    const msg = await fn();
    setBusy(false);
    if (msg) setError(msg);
    return msg;
  };

  const submit = async () => {
    if (!validEmail(email)) return setError('Enter your email, like jess@gmail.com.');
    if (mode === 'signIn') {
      if (!password) return setError('Enter your password.');
      return void run(() => account.signIn(email, password));
    }
    if (password.length < MIN_PASSWORD) return setError(`Pick a password with at least ${MIN_PASSWORD} characters.`);
    // Already have an account with that email: same form, now signing in.
    if ((await run(() => account.signUp(email, password))) === ACCOUNT_EXISTS) setMode('signIn');
  };
  const forgot = async () => {
    if (!validEmail(email)) return setError('Enter your email above, then tap Forgot password.');
    if ((await run(() => account.sendPasswordReset(email))) === null) {
      setCode('');
      setPassword('');
      setStep('reset');
    }
  };
  const reset = async () => {
    if (code.length < 6) return setError('Enter the 6-digit code from the email.');
    if (password.length < MIN_PASSWORD) return setError(`Pick a password with at least ${MIN_PASSWORD} characters.`);
    await run(() => account.resetPassword(email, code, password));
  };
  const switchMode = () => {
    setMode(mode === 'signUp' ? 'signIn' : 'signUp');
    setError(null);
  };
  const saveProfile = async () => {
    if (!nameShown.trim()) return setError('Add your name so friends know it’s you.');
    if (!validHandle(handleShown)) return setError('Handles use 2 to 24 lowercase letters, numbers, dots or underscores.');
    const e164 = phone.trim() ? normalizePhone(phone) : null;
    if (phone.trim() && !e164) return setError('That phone number doesn’t look right. Check it, or leave it empty.');
    await run(async () => {
      if (await account.handleTaken(handleShown)) return 'That handle is taken. Try another.';
      const msg = await account.createProfile({ name: nameShown, handle: handleShown, color, movedIn: moved === null ? null : monthsAgo(moved), photo });
      // The number is a nice-to-have: a failure here never blocks your map.
      if (!msg && e164) await setMyPhone(e164).catch(() => undefined);
      return msg;
    });
  };

  if (session.status === 'loading') {
    return (
      <View style={[styles.root, styles.center, { backgroundColor: p.bg }]}>
        <ActivityIndicator color={p.ink2} />
      </View>
    );
  }

  return (
    <KeyboardAvoidingView style={[styles.root, { backgroundColor: p.bg }]} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView contentContainerStyle={[styles.pad, { paddingTop: insets.top + 36, paddingBottom: insets.bottom + 24 }]} keyboardShouldPersistTaps="handled">
        <Logo size={34} />

        {shownStep === 'start' && (
          <>
            <Text style={[styles.hero, { color: p.ink }]}>Keep your New York.</Text>
            <Text style={[styles.body, { color: p.ink2 }]}>
              Sign in so your places, scores and notes are saved, and you can compare places with friends.
            </Text>

            <View style={styles.block}>
              {Apple && account.appleAvailable && (
                <Apple.AppleAuthenticationButton
                  buttonType={Apple.AppleAuthenticationButtonType.CONTINUE}
                  buttonStyle={p.scheme === 'dark' ? Apple.AppleAuthenticationButtonStyle.WHITE : Apple.AppleAuthenticationButtonStyle.BLACK}
                  cornerRadius={27}
                  style={styles.apple}
                  onPress={() => run(() => account.signInWithApple())}
                />
              )}
              {Apple && account.appleAvailable && <Text style={[styles.or, { color: p.ink3 }]}>or</Text>}
              <TextInput
                value={email}
                onChangeText={(t) => {
                  setEmail(t);
                  setError(null);
                }}
                placeholder="Email"
                placeholderTextColor={p.ink3}
                autoCapitalize="none"
                autoCorrect={false}
                autoComplete="email"
                keyboardType="email-address"
                textContentType={mode === 'signUp' ? 'emailAddress' : 'username'}
                returnKeyType="next"
                submitBehavior="submit"
                onSubmitEditing={() => passwordRef.current?.focus()}
                style={[styles.input, { color: p.ink, backgroundColor: p.fill }]}
                accessibilityLabel="Email"
              />
              <TextInput
                ref={passwordRef}
                value={password}
                onChangeText={(t) => {
                  setPassword(t);
                  setError(null);
                }}
                placeholder={mode === 'signUp' ? `New password (${MIN_PASSWORD}+ characters)` : 'Password'}
                placeholderTextColor={p.ink3}
                secureTextEntry
                autoCapitalize="none"
                autoCorrect={false}
                // iPhone suggests a strong password for a new account and fills the saved one after.
                textContentType={mode === 'signUp' ? 'newPassword' : 'password'}
                autoComplete={mode === 'signUp' ? 'new-password' : 'current-password'}
                passwordRules={`minlength: ${MIN_PASSWORD};`}
                returnKeyType="go"
                onSubmitEditing={submit}
                style={[styles.input, { color: p.ink, backgroundColor: p.fill }]}
                accessibilityLabel={mode === 'signUp' ? 'New password' : 'Password'}
              />
              <Pressable onPress={submit} disabled={busy} style={[styles.primary, { backgroundColor: p.accent, opacity: busy ? 0.6 : 1 }]} accessibilityRole="button">
                {busy ? (
                  <ActivityIndicator color={p.accentInk} />
                ) : (
                  <Text style={[styles.primaryText, { color: p.accentInk }]}>{mode === 'signUp' ? 'Create account' : 'Sign in'}</Text>
                )}
              </Pressable>
            </View>
            <View style={styles.links}>
              <Pressable onPress={switchMode} style={styles.secondary} accessibilityRole="button">
                <Text style={[styles.secondaryText, { color: p.ink2 }]}>{mode === 'signUp' ? 'Have an account? Sign in' : 'New here? Create an account'}</Text>
              </Pressable>
              {mode === 'signIn' && (
                <Pressable onPress={forgot} disabled={busy} style={styles.secondary} accessibilityRole="button">
                  <Text style={[styles.secondaryText, { color: p.ink2 }]}>Forgot password?</Text>
                </Pressable>
              )}
            </View>
            <Text style={[styles.fine, { color: p.ink3 }]}>We never know where you are. Only the places you add.</Text>
            <Text style={[styles.legal, { color: p.ink3 }]}>
              By continuing, you agree to the{' '}
              <Text onPress={() => void Linking.openURL(LINKS.terms)} style={styles.legalLink} accessibilityRole="link">
                Terms
              </Text>{' '}
              and{' '}
              <Text onPress={() => void Linking.openURL(LINKS.privacy)} style={styles.legalLink} accessibilityRole="link">
                Privacy Policy
              </Text>
              .
            </Text>
          </>
        )}

        {shownStep === 'reset' && (
          <>
            <Text style={[styles.title, { color: p.ink }]}>New password.</Text>
            <Text style={[styles.body, { color: p.ink2 }]}>We emailed a 6-digit code to {email.trim()}. Enter it and pick a new password.</Text>
            <View style={styles.block}>
              <TextInput
                value={code}
                onChangeText={(t) => {
                  setCode(t.replace(/\D/g, '').slice(0, 6));
                  setError(null);
                }}
                placeholder="000000"
                placeholderTextColor={p.ink3}
                keyboardType="number-pad"
                textContentType="oneTimeCode"
                autoComplete="one-time-code"
                autoFocus
                maxLength={6}
                style={[styles.input, styles.code, { color: p.ink, backgroundColor: p.fill }]}
                accessibilityLabel="6-digit code"
              />
              <TextInput
                value={password}
                onChangeText={(t) => {
                  setPassword(t);
                  setError(null);
                }}
                placeholder={`New password (${MIN_PASSWORD}+ characters)`}
                placeholderTextColor={p.ink3}
                secureTextEntry
                autoCapitalize="none"
                autoCorrect={false}
                textContentType="newPassword"
                autoComplete="new-password"
                passwordRules={`minlength: ${MIN_PASSWORD};`}
                returnKeyType="go"
                onSubmitEditing={reset}
                style={[styles.input, { color: p.ink, backgroundColor: p.fill }]}
                accessibilityLabel="New password"
              />
              <Pressable onPress={reset} disabled={busy} style={[styles.primary, { backgroundColor: p.accent, opacity: busy ? 0.6 : 1 }]} accessibilityRole="button">
                {busy ? <ActivityIndicator color={p.accentInk} /> : <Text style={[styles.primaryText, { color: p.accentInk }]}>Save and sign in</Text>}
              </Pressable>
            </View>
            <Pressable onPress={forgot} disabled={busy} style={styles.secondary} accessibilityRole="button">
              <Text style={[styles.secondaryText, { color: p.ink2 }]}>Send a new code</Text>
            </Pressable>
            <Pressable onPress={() => setStep('start')} style={styles.secondary} accessibilityRole="button">
              <Text style={[styles.secondaryText, { color: p.ink2 }]}>Back to sign in</Text>
            </Pressable>
          </>
        )}

        {shownStep === 'profile' && (
          <>
            <Text style={[styles.title, { color: p.ink }]}>What should friends call you?</Text>
            <View style={styles.block}>
              <Pressable
                onPress={async () => {
                  const picked = await pickPhoto({ square: true }).catch(() => null);
                  if (picked) setPhoto(picked);
                }}
                style={({ pressed }) => [styles.photoRow, { opacity: pressed ? 0.7 : 1 }]}
                accessibilityRole="button"
                accessibilityLabel={photo ? 'Change your photo' : 'Add a photo'}
              >
                <Avatar person={{ id: 'me', handle: handleShown, name: nameShown.trim() || '?', color, ...(photo ? { photo } : {}) }} size={72} />
                <View>
                  <Text style={[styles.photoTitle, { color: p.ink }]}>{photo ? 'Change photo' : 'Add a photo'}</Text>
                  <Text style={[styles.photoHint, { color: p.ink3 }]}>So friends know it’s you.</Text>
                </View>
              </Pressable>
              <Text style={[styles.label, { color: p.ink2 }]}>Name</Text>
              <TextInput
                value={nameShown}
                onChangeText={(t) => {
                  setName(t.slice(0, 40));
                  setError(null);
                }}
                placeholder="Jess Park"
                placeholderTextColor={p.ink3}
                autoComplete="name"
                textContentType="name"
                style={[styles.input, { color: p.ink, backgroundColor: p.fill }]}
                accessibilityLabel="Name"
              />
              <Text style={[styles.label, { color: p.ink2 }]}>Handle</Text>
              <View style={[styles.handleRow, { backgroundColor: p.fill }]}>
                <Text style={[styles.at, { color: p.ink3 }]}>@</Text>
                <TextInput
                  value={handleShown}
                  onChangeText={(t) => {
                    setHandle(handleFrom(t));
                    setHandleEdited(true);
                    setError(null);
                  }}
                  placeholder="jesspark"
                  placeholderTextColor={p.ink3}
                  autoCapitalize="none"
                  autoCorrect={false}
                  style={[styles.handleInput, { color: p.ink }]}
                  accessibilityLabel="Handle"
                />
              </View>
              <Text style={[styles.label, { color: p.ink2 }]}>Phone (optional)</Text>
              <TextInput
                value={phone}
                onChangeText={(t) => {
                  setPhone(t.slice(0, 24));
                  setError(null);
                }}
                placeholder="(212) 555-0123"
                placeholderTextColor={p.ink3}
                keyboardType="phone-pad"
                autoComplete="tel"
                textContentType="telephoneNumber"
                style={[styles.input, { color: p.ink, backgroundColor: p.fill }]}
                accessibilityLabel="Phone, optional"
              />
              <Text style={[styles.photoHint, { color: p.ink3, marginTop: 6 }]}>So friends who have your number can find you. Never shown to anyone.</Text>
              <Text style={[styles.label, { color: p.ink2 }]}>Your color on friends’ maps</Text>
              <ColorSwatches value={color} onChange={setColor} />
              <Text style={[styles.label, { color: p.ink2 }]}>When did you move to New York?</Text>
              <View style={styles.chips}>
                {MOVED.map((m) => (
                  <Pressable
                    key={m.label}
                    onPress={() => setMoved(moved === m.months ? null : m.months)}
                    style={[styles.chip, { backgroundColor: moved === m.months ? p.ink : p.fill }]}
                    accessibilityRole="radio"
                    accessibilityState={{ selected: moved === m.months }}
                  >
                    <Text style={{ color: moved === m.months ? p.bg : p.ink, fontSize: 14.5 }}>{m.label}</Text>
                  </Pressable>
                ))}
              </View>
              <Pressable onPress={saveProfile} disabled={busy} style={[styles.primary, { backgroundColor: p.accent, opacity: busy ? 0.6 : 1, marginTop: 22 }]} accessibilityRole="button">
                {busy ? <ActivityIndicator color={p.accentInk} /> : <Text style={[styles.primaryText, { color: p.accentInk }]}>Start my map</Text>}
              </Pressable>
              <Pressable onPress={() => account.signOut()} style={styles.secondary} accessibilityRole="button">
                <Text style={[styles.secondaryText, { color: p.ink2 }]}>Sign out</Text>
              </Pressable>
            </View>
          </>
        )}

        {error && (
          <Text style={[styles.error, { color: p.ink }]} accessibilityLiveRegion="polite">
            {error}
          </Text>
        )}
      </ScrollView>
      {/* Swipe in from the left edge: back from the reset to sign in, like Back. */}
      {shownStep === 'reset' && <SwipeBack onBack={() => setStep('start')} />}
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  center: { alignItems: 'center', justifyContent: 'center' },
  pad: { paddingHorizontal: 24 },
  hero: { ...fonts.display, fontSize: 52, lineHeight: 54, letterSpacing: -2, marginTop: 18 },
  title: { ...fonts.display, fontSize: 36, lineHeight: 40, letterSpacing: -1.2, marginTop: 18 },
  body: { fontSize: 17, lineHeight: 24, marginTop: 12 },
  block: { marginTop: 28, gap: 10 },
  apple: { height: 54, width: '100%' },
  or: { textAlign: 'center', fontSize: 14, marginVertical: 2 },
  input: { height: 54, borderRadius: radius.md, paddingHorizontal: 16, fontSize: 17 },
  code: { fontSize: 28, letterSpacing: 10, textAlign: 'center' },
  primary: { height: 54, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
  primaryText: { fontSize: 17, letterSpacing: -0.2 },
  secondary: { alignItems: 'center', paddingVertical: 12 },
  links: { marginTop: 4 },
  secondaryText: { fontSize: 15.5, textDecorationLine: 'underline' },
  fine: { fontSize: 13.5, lineHeight: 19, marginTop: 18, textAlign: 'center' },
  legal: { fontSize: 12.5, lineHeight: 18, marginTop: 10, textAlign: 'center' },
  legalLink: { textDecorationLine: 'underline' },
  label: { fontSize: 14, marginTop: 8 },
  handleRow: { flexDirection: 'row', alignItems: 'center', height: 54, borderRadius: radius.md, paddingHorizontal: 16 },
  at: { fontSize: 17, marginRight: 2 },
  handleInput: { flex: 1, fontSize: 17, height: 52 },
  photoRow: { flexDirection: 'row', alignItems: 'center', gap: 14, marginBottom: 6 },
  photoTitle: { fontSize: 16 },
  photoHint: { fontSize: 13.5, marginTop: 2 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { paddingHorizontal: 14, height: 38, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
  error: { fontSize: 15, lineHeight: 21, marginTop: 18 },
});
