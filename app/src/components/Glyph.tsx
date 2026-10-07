import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import type { ComponentProps } from 'react';

import { kindIcon } from '@/lib/kinds';
import type { Category } from '@/lib/types';
import { categoryIcon } from '@/theme';

type IconName = ComponentProps<typeof MaterialCommunityIcons>['name'];

/** A place's icon: its kind's (steak for a butcher) when known, else its category's. */
export function CategoryGlyph({ category, kind, size, color }: { category: Category; kind?: string | null; size: number; color: string }) {
  return <MaterialCommunityIcons name={kindIcon(kind, category, categoryIcon) as IconName} size={size} color={color} />;
}

export function Icon({ name, size = 20, color }: { name: IconName; size?: number; color: string }) {
  return <MaterialCommunityIcons name={name} size={size} color={color} />;
}

export type { IconName };
