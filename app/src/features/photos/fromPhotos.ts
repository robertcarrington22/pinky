// Places from your camera roll (proposal 2, Oct 21, 2026). With your OK (the Photos
// permission), the phone reads where and when your last two weeks of photos were taken,
// groups them into moments (lib/moments), leaves out home and work, and asks the same "What's
// here?" lookup press and hold uses for a food, drink or night-out place right there. Nothing
// about your photos is kept or sent anywhere else: only the spot of each moment goes to that
// lookup, and only the places you choose to add are saved (with the photo, if you like).
// Loaded lazily: the web preview and builds without the module simply don't offer it.
import { Platform } from 'react-native';

import { fetchDirectoryPois } from '@/data/nearby';
import { storage } from '@/data/storage';
import { getState } from '@/data/store';
import { CITY } from '@/lib/city';
import { pickPlace, toMoments, withoutRoutine, type Shot } from '@/lib/moments';
import { mergeNearby, type Poi } from '@/lib/poi';

export type PhotoSuggestion = {
  /** The moment's key ("Not here" remembers it). */
  key: string;
  day: string;
  poi: Poi;
  /** The newest photo from the moment, to show and (if you add the place) to keep. */
  photo: { uri: string; width?: number; height?: number } | null;
  photos: number;
};

type Lib = typeof import('expo-media-library/legacy');
const DAYS = 14;
const MAX_PHOTOS = 300;
const MAX_SUGGESTIONS = 5;
const DISMISSED = 'places.photoMomentsNo';

async function lib(): Promise<Lib | null> {
  if (Platform.OS === 'web') return null;
  try {
    return await import('expo-media-library/legacy');
  } catch {
    return null;
  }
}

/** Whether the phone can do this, and whether you've said yes. */
export async function photoAccess(): Promise<'unavailable' | 'undetermined' | 'granted' | 'denied'> {
  const ML = await lib();
  if (!ML) return 'unavailable';
  const perm = await ML.getPermissionsAsync(false).catch(() => null);
  if (!perm) return 'unavailable';
  return perm.granted ? 'granted' : perm.canAskAgain ? 'undetermined' : 'denied';
}

export async function askPhotoAccess(): Promise<boolean> {
  const ML = await lib();
  if (!ML) return false;
  const perm = await ML.requestPermissionsAsync(false).catch(() => null);
  return !!perm?.granted;
}

function dismissed(): Set<string> {
  try {
    return new Set(JSON.parse(storage.get(DISMISSED) || '[]') as string[]);
  } catch {
    return new Set();
  }
}

/** "Not here": never suggest this moment again. */
export function dismissMoment(key: string) {
  const keys = [...dismissed(), key].slice(-200);
  storage.set(DISMISSED, JSON.stringify(keys));
}

export async function findPlacesInPhotos(): Promise<PhotoSuggestion[]> {
  const ML = await lib();
  if (!ML) return [];
  const page = await ML.getAssetsAsync({
    first: MAX_PHOTOS,
    mediaType: ML.MediaType.photo,
    sortBy: [[ML.SortBy.creationTime, false]],
    createdAfter: Date.now() - DAYS * 86_400_000,
  });

  const shots: Shot[] = [];
  const files = new Map<string, PhotoSuggestion['photo']>();
  for (let i = 0; i < page.assets.length; i += 12) {
    const infos = await Promise.all(page.assets.slice(i, i + 12).map((a) => ML.getAssetInfoAsync(a, { shouldDownloadFromNetwork: false }).catch(() => null)));
    for (const info of infos) {
      if (!info?.location) continue;
      shots.push({ id: info.id, at: info.creationTime, coord: { latitude: info.location.latitude, longitude: info.location.longitude } });
      files.set(info.id, info.localUri ? { uri: info.localUri, width: info.width, height: info.height } : null);
    }
  }

  const no = dismissed();
  const s = getState();
  const mine = new Map(s.visits.filter((v) => v.userId === s.meId).map((v) => [v.placeId, v]));
  const myPlaces = [...s.places.values()].filter((pl) => mine.has(pl.id));
  const out: PhotoSuggestion[] = [];
  const seen = new Set<string>();
  for (const m of withoutRoutine(toMoments(shots, CITY.timeZone))) {
    if (out.length >= MAX_SUGGESTIONS) break;
    if (no.has(m.key)) continue;
    const dir = await fetchDirectoryPois(m.coord);
    const poi = pickPlace(mergeNearby(m.coord, myPlaces, dir ?? []));
    if (!poi || seen.has(poi.name.toLowerCase())) continue;
    // Already scored: nothing to add. On your list: it's a check-off.
    if (poi.placeId && mine.get(poi.placeId)?.status === 'been') continue;
    seen.add(poi.name.toLowerCase());
    out.push({ key: m.key, day: m.day, poi, photo: files.get(m.shots[0]) ?? null, photos: m.shots.length });
  }
  return out;
}
