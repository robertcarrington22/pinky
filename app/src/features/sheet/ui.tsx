// Small shared building blocks for sheet content.
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { Text } from '@/components/Text';
import { Icon, type IconName } from '@/components/Glyph';
import { fonts, radius, usePalette } from '@/theme';

export function SheetTitle({ title, subtitle, right }: { title: string; subtitle?: ReactNode; right?: ReactNode }) {
  const p = usePalette();
  return (
    <View style={styles.titleRow}>
      <View style={{ flex: 1 }}>
        <Text style={[styles.title, { color: p.ink }]} numberOfLines={2}>
          {title}
        </Text>
        {subtitle ? <Text style={[styles.subtitle, { color: p.ink2 }]}>{subtitle}</Text> : null}
      </View>
      {right}
    </View>
  );
}

export function SectionLabel({ children }: { children: ReactNode }) {
  const p = usePalette();
  return <Text style={[styles.section, { color: p.ink3 }]}>{children}</Text>;
}

export function PillButton({
  icon,
  label,
  onPress,
  tone = 'plain',
}: {
  icon?: IconName;
  label: string;
  onPress: () => void;
  tone?: 'plain' | 'accent' | 'ink';
}) {
  const p = usePalette();
  const bg = tone === 'accent' ? p.accent : tone === 'ink' ? p.ink : p.fill;
  const fg = tone === 'accent' ? p.accentInk : tone === 'ink' ? p.bg : p.ink;
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [styles.pill, { backgroundColor: bg, opacity: pressed ? 0.75 : 1, transform: [{ scale: pressed ? 0.97 : 1 }] }]}
    >
      {icon && <Icon name={icon} size={17} color={fg} />}
      <Text style={[styles.pillText, { color: fg }]}>{label}</Text>
    </Pressable>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  const p = usePalette();
  return <Text style={[styles.empty, { color: p.ink2 }]}>{children}</Text>;
}

const styles = StyleSheet.create({
  titleRow: { flexDirection: 'row', alignItems: 'flex-start', paddingHorizontal: 16, paddingTop: 6, paddingBottom: 10, gap: 12 },
  title: { ...fonts.display, fontSize: 28, lineHeight: 33, letterSpacing: -0.7 },
  subtitle: { marginTop: 3, fontSize: 15, lineHeight: 20 },
  // Sentence case, quiet: a section is a pause, not a banner.
  section: {
    paddingHorizontal: 16,
    marginTop: 22,
    marginBottom: 4,
    fontSize: 13.5,
    fontWeight: '600',
  },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    height: 40,
    borderRadius: radius.pill,
  },
  pillText: { fontSize: 14.5, fontWeight: '600' },
  empty: { paddingHorizontal: 16, paddingVertical: 12, fontSize: 15, lineHeight: 21 },
});
