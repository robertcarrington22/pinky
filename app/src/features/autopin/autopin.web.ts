// Web preview: there's no background location in a browser. Auto check-in is phone-only.
import type { LatLng } from '@/lib/types';

export const AUTOPIN_TASK = 'places-autopin';
export const isAutopinOn = (): boolean => false;
export const enableAutopin = async (_from: LatLng | null): Promise<boolean> => false;
export const disableAutopin = async (): Promise<void> => undefined;
export const refreshRegions = async (_from: LatLng | null): Promise<void> => undefined;
export const processDueArrivals = (): string[] => [];
