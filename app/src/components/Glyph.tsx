import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import type { ComponentProps } from 'react';

import type { Category } from '@/lib/types';
import { categoryIcon } from '@/theme';

type IconName = ComponentProps<typeof MaterialCommunityIcons>['name'];

export function CategoryGlyph({ category, size, color }: { category: Category; size: number; color: string }) {
  return <MaterialCommunityIcons name={categoryIcon[category] as IconName} size={size} color={color} />;
}

export function Icon({ name, size = 20, color }: { name: IconName; size?: number; color: string }) {
  return <MaterialCommunityIcons name={name} size={size} color={color} />;
}

export type { IconName };
