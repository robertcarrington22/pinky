// The app is one screen: the map, floating chrome, and one sheet.
import BottomSheet, { BottomSheetFooter, BottomSheetScrollView, type BottomSheetFooterProps } from '@gorhom/bottom-sheet';
import * as Haptics from 'expo-haptics';
import { useAnimatedReaction, useSharedValue } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { router, useFocusEffect, useNavigation } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState, Keyboard, Platform, Pressable, StyleSheet, View, useWindowDimensions, type StyleProp, type ViewStyle } from 'react-native';

import { Text } from '@/components/Text';
import { Feather } from '@/components/Feather';
import { Glass } from '@/components/Glass';
import { Icon } from '@/components/Glyph';
import { PlacesMap } from '@/components/map/PlacesMap';
import type { CameraState, PlacesMapHandle } from '@/components/map/types';
import { fetchDirectoryPois } from '@/data/nearby';
import { api, getState, mockRanking, useStore, type State } from '@/data/store';
import { AddFooter, AddPlace, type AddBar } from '@/features/add/AddPlace';
import { AskPanel, matchPick } from '@/features/ask/AskPanel';
import { Paywall } from '@/features/plus/Paywall';
import { onboarding } from '@/data/onboarding';
import { PAYWALL_ON, PLUS_ON, plus } from '@/data/plus';
import type { Pick as AskPick } from '@/data/assistant';
import { processDueArrivals, refreshRegions } from '@/features/autopin/autopin';
import * as Notifications from 'expo-notifications';
import { ListPanel } from '@/features/list/ListPanel';
import { LocationCard } from '@/features/location/LocationCard';
import { GLASS_CHROME } from '@/features/chrome';
import { useTabBarHeight } from '@/features/tabs/TabBar';
import { useMapRequests } from '@/features/map/openOnMap';
import { useMyLocation } from '@/features/location/useMyLocation';
import { lensKey } from '@/features/lens/FaceRow';
import { MapGuide, useMapGuide } from '@/features/map/MapGuide';
import { HoldHint, useHoldHint } from '@/features/map/HoldHint';
import { useGlide } from '@/features/map/useGlide';
import { MapControls, NeighborhoodTitle, PicksChip, TopFade } from '@/features/map/Overlay';
import { useMapLayer } from '@/features/map/useMapLayer';
import { PlaceCardAny } from '@/features/place/variants';
import { LedgerCard } from '@/features/place/variants/Ledger';
import { FriendsPanel, HoodPanel, InViewPanel, NycPanel, PersonPanel, PicksPanel, SearchResults } from '@/features/sheet/panels';
import { searchBar, useSearchBar } from '@/features/search/searchBar';
import { SearchStarters, rememberSearch } from '@/features/sheet/SearchStarters';
import { SwipeBack } from '@/features/sheet/SwipeBack';
import { nextTierZoom, type MergedBubble } from '@/lib/bubbles';
import { BUBBLE_ZOOM, boundsCenter, distanceM, longitudeDeltaForZoom, metersPerPoint, zoomToFit } from '@/lib/geo';
import { itemsForLens } from '@/lib/lens';
import { neighborhoodAt, neighborhoodById, scopeForView, scopeOfNeighborhood } from '@/lib/neighborhoods';
import { friendsPicks } from '@/lib/picks';
import { sourceLabel, sourceOf } from '@/lib/shared';
import { NEAR_M, holdReachM, mergeNearby, samePlace, type Poi } from '@/lib/poi';
import type { LatLng, Lens } from '@/lib/types';
import { count } from '@/lib/words';
import { fonts, radius, usePalette } from '@/theme';

const BOROUGH_ZOOM = 12.4;

/** "where should I eat tonight?" goes to the assistant; "lucali" is a search. */
function looksLikeQuestion(q: string): boolean {
  const t = q.trim().toLowerCase();
  return t.endsWith('?') || /^(where|what|which|best|good|somewhere|any|recommend|plan|find me|i want|i need|show me)\b/.test(t) || t.split(/\s+/).length >= 5;
}
// Until we know where you are: all of New York. The map flies to you the moment it can,
// so opening the app is the city closing in on where you're standing.
const FALLBACK: CameraState = { center: { latitude: 40.728, longitude: -73.965 }, zoom: 11.4 };
/** Where the map opens on you (and the locate button goes): street level, your block's places visible. */
const HOME_ZOOM = 17;

export default function MapScreen() {
  const p = usePalette();
  const map = useRef<PlacesMapHandle>(null);
  const sheet = useRef<BottomSheet>(null);
  const cameraCenter = useRef<LatLng>(FALLBACK.center);
  // Search opened from another tab mounts the map with its results up.
  // -1: no sheet at all, the map at rest (see `settle`).
  const [startAt] = useState(() => (searchBar.get().open ? 2 : -1));
  const [sheetIndex, setSheetIndex] = useState(startAt);

  const meId = useStore((s) => s.meId);
  const people = useStore((s) => s.people);
  const places = useStore((s) => s.places);
  const visits = useStore((s) => s.visits);
  const thoughts = useStore((s) => s.thoughts);
  const sends = useStore((s) => s.sends);
  const lists = useStore((s) => s.lists);
  const s: State = useMemo(() => ({ meId, people, places, visits, thoughts, sends, lists }), [meId, people, places, visits, thoughts, sends, lists]);

  const [lens, setLens] = useState<Lens>({ kind: 'me' });
  // Something in the sheet closed: the sheet goes away, no handle left behind.
  const settle = useCallback(() => sheet.current?.close(), []);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [draft, setDraft] = useState<LatLng | null>(null);
  const [session, setSession] = useState(0); // one per press-and-hold, keys the add form
  const [nearby, setNearby] = useState<Poi[] | null>(null);
  const [picked, setPicked] = useState<Poi | null>(null);
  const [lookFailed, setLookFailed] = useState(false);
  const [lookTry, setLookTry] = useState(0);
  // What's typed in the tab bar's search field (features/search/searchBar).
  const { open: searchOpen, query } = useSearchBar();
  const [zoom, setZoom] = useState(FALLBACK.zoom);
  const [viewCenter, setViewCenter] = useState<LatLng>(FALLBACK.center);
  // A bubble you tapped open: its name and places, listed in the sheet.
  const [openBubble, setOpenBubble] = useState<{ name: string; with: string[]; ids: string[] } | null>(null);

  // Location: the camera opens on you at street level, so press and hold drops a pin right
  // where you're standing (the "Drop a pin" button is gone; Robert, Oct 12, 2026).
  const loc = useMyLocation();
  // Location is how Places works, so it asks every launch until it's on; "Not now" only lasts this session.
  const [snoozed, setSnoozed] = useState(() => onboarding.locationSkipped());
  // First time on the map: a short guide to what you can do (press and hold first).
  const { show: showGuide, done: holdHintDone } = useMapGuide();
  // Until your first press and hold, a pill says how to add a pin (HoldHint).
  const { show: showHold, done: holdDone } = useHoldHint();
  const [offCard, setOffCard] = useState(false);
  const [askCard, setAskCard] = useState(false);
  const dropAfterAllow = useRef(false);
  const [dropping, setDropping] = useState(false); // the card was opened by "Drop a pin"
  const [hoodId, setHoodId] = useState<string | null>(neighborhoodAt(FALLBACK.center)?.id ?? null);
  const [is3d, setIs3d] = useState(false);
  // Your list: open state and where the map was looking when it opened (for "Nearest").
  const [listFrom, setListFrom] = useState<LatLng | null>(null);
  // Home's filtered places ("Show these on the map"): only their pins until you tap Show all.
  const [only, setOnly] = useState<Set<string> | null>(null);
  // Ask Places: open state (with an optional question from the search box) and the picks on the map.
  const [ask, setAsk] = useState<{ question?: string; key: number; near: LatLng } | null>(null);
  const [askPicks, setAskPicks] = useState<AskPick[]>([]);
  // Pinky+ paywall, with the request that brought you here (so it can carry on after).
  const [paywall, setPaywall] = useState<{ query?: string } | null>(null);
  // The add sheet's Save, pinned to the bottom of the sheet so it's always in reach.
  const [addBar, setAddBar] = useState<AddBar | null>(null);
  // A place from search that isn't on your map yet: the same Ledger card, before it's pinned.
  const [preview, setPreview] = useState<Poi | null>(null);
  // Where the map was looking when you started typing, for nearest-first search results.
  const [searchFrom, setSearchFrom] = useState<LatLng>(FALLBACK.center);

  const ranking = useMemo(() => mockRanking(s), [s]);
  // Friends' picks: what friends gave 8+ that you haven't been to, nearest to where the map looks.
  const picks = useMemo(() => friendsPicks(meId, visits, places, viewCenter), [meId, visits, places, viewCenter]);
  const pickFaces = useMemo(() => {
    const ids = [...new Set(picks.flatMap((pk) => pk.lovers.map((l) => l.userId)))];
    return ids.map((id) => people.find((x) => x.id === id)).filter((x): x is (typeof people)[number] => !!x);
  }, [picks, people]);
  const lensItems = useMemo(() => itemsForLens(lens, { meId, places, visits, ranking }), [lens, meId, places, visits, ranking]);
  // While your list is open, the map shows only what's on it; from Home's filter, only those places.
  const items = useMemo(
    () => (listFrom ? lensItems.filter((i) => i.role === 'want') : only ? lensItems.filter((i) => only.has(i.place.id)) : lensItems),
    [lensItems, listFrom, only],
  );
  // The title names what's on screen (lib/neighborhoods scopeForView): the neighborhood, the
  // area, the borough when most of the land you see is in it (all of Manhattan says Manhattan),
  // New York City otherwise. While adding or viewing a place, it names that place's neighborhood.
  const screen = useWindowDimensions();
  const focusHoodId = draft ? neighborhoodAt(draft)?.id : selectedId ? places.get(selectedId)?.neighborhoodId : undefined;
  const viewScope = useMemo(() => {
    const m = metersPerPoint(zoom, viewCenter.latitude);
    // The map you see sits above the resting sheet and tab bar (about 190 pt), so its middle is
    // above the camera's center, which hides behind the sheet.
    const seen = Math.max(200, screen.height - 190);
    const middle = { latitude: viewCenter.latitude + ((screen.height - seen) / 2) * (m / 111_320), longitude: viewCenter.longitude };
    return scopeForView(middle, m * screen.width, m * seen);
  }, [zoom, viewCenter, screen.width, screen.height]);
  const scope = (focusHoodId && scopeOfNeighborhood(focusHoodId)) || viewScope;
  const { layer, tier } = useMapLayer({ items, zoom, selectedId, people, lensKey: lensKey(lens) });

  // How far "What's here?" reaches: a fingertip at the zoom you held at (set by onLongPress);
  // street level once the pin is dragged or dropped some other way.
  const holdReach = useRef(NEAR_M);

  // "What's here?": name the real places around the press so you can pick one.
  useEffect(() => {
    if (!draft) return;
    let live = true;
    const reach = holdReach.current;
    fetchDirectoryPois(draft, reach).then((dir) => {
      if (!live) return;
      setLookFailed(dir === null);
      setNearby(mergeNearby(draft, [...getState().places.values()], dir ?? [], reach));
    });
    return () => {
      live = false;
    };
  }, [draft, lookTry]);

  const startDraft = useCallback((coord: LatLng | null, preset: Poi | null = null) => {
    holdReach.current = NEAR_M;
    setPreview(null);
    setDraft(coord);
    setNearby(null);
    setPicked(preset);
    setLookFailed(false);
  }, []);

  // The sheet floats above the tab bar. `peek` is where map chrome sits: the sheet's
  // resting height (handle + search + faces) plus the tab bar under it.
  const tabBar = useTabBarHeight();
  // The sheet's top edge feathers only once something is under it.
  const [sheetScrolled, setSheetScrolled] = useState(false);
  const onSheetScroll = useCallback((e: { nativeEvent: { contentOffset: { y: number } } }) => {
    const under = e.nativeEvent.contentOffset.y > 2;
    setSheetScrolled((was) => (was === under ? was : under));
  }, []);
  const peek = SHEET_PEEK + tabBar;
  const snapPoints = useMemo(() => [SHEET_PEEK, '52%', '88%'], []);
  // Where a flown-to place should sit: the middle of the map left above the half-height sheet.
  const halfOffset = Math.round(screen.height / 2 - (screen.height * 0.48) / 2 - 24);

  const onCamera = useCallback((c: CameraState) => {
    cameraCenter.current = c.center;
    // Coarse (~100 m) so panning doesn't re-place the neighborhood names every frame.
    const coarse = { latitude: Math.round(c.center.latitude * 1000) / 1000, longitude: Math.round(c.center.longitude * 1000) / 1000 };
    setViewCenter((v) => (v.latitude === coarse.latitude && v.longitude === coarse.longitude ? v : coarse));
    setZoom((z) => (Math.abs(z - c.zoom) > 0.04 ? Math.round(c.zoom * 20) / 20 : z));
    const n = c.zoom >= 10 ? (neighborhoodAt(c.center, c.zoom < BOROUGH_ZOOM ? 6000 : 400)?.id ?? null) : null;
    setHoodId((prev) => (prev === n ? prev : n));
  }, []);

  // Open on you at street level, close enough to press and hold right where you're standing
  // (Robert, Oct 12, 2026): straight to where the phone last knew you were, then onto a fresh
  // fix if you've moved since.
  const flewHome = useRef(false);
  // Once you've pressed, opened or searched something, the camera is yours: a late GPS fix
  // never yanks it away.
  const tookOver = useRef(false);
  const { status: locStatus, fix: locFix, glance: locGlance } = loc;
  useEffect(() => {
    if (locStatus !== 'granted' || flewHome.current) return;
    (async () => {
      const first = await locGlance();
      if (first && !tookOver.current) {
        flewHome.current = true;
        map.current?.flyTo(first, { zoom: HOME_ZOOM });
      }
      const f = await locFix();
      if (f && !tookOver.current && (!first || distanceM(first, f.coord) > 60)) {
        flewHome.current = true;
        map.current?.flyTo(f.coord, { zoom: HOME_ZOOM });
      }
    })().catch(() => undefined);
  }, [locStatus, locFix, locGlance]);

  // A card opened from Home closes back to Home (openOnMap's `back`); anything else you do
  // on the map, or leaving it, forgets that.
  const backTo = useRef<string | null>(null);
  // A card opened from search results closes back to them (the X, a swipe down, the edge
  // swipe), with what you'd typed and the results as they were (Robert, Dec 8, 2026: swipe
  // the card down and the search comes back). Opening anything else forgets it.
  const fromSearch = useRef<{ query: string; from: LatLng } | null>(null);
  const restoreFrom = useRef<LatLng | null>(null);
  useFocusEffect(
    useCallback(
      () => () => {
        backTo.current = null;
        // Leaving the map (a list or a friend's page opened over it) closes the search.
        searchBar.close();
      },
      [],
    ),
  );
  const select = useCallback(
    (placeId: string) => {
      const place = places.get(placeId);
      if (!place) return;
      backTo.current = null;
      fromSearch.current = null;
      tookOver.current = true;
      startDraft(null);
      setSelectedId(placeId);
      sheet.current?.snapToIndex(1); // tall enough for the card's headline and actions
      map.current?.flyTo(place.coord, { zoom: Math.max(zoom, 16.4), pitch: 52, offsetY: halfOffset });
    },
    [places, zoom, startDraft, halfOffset],
  );

  // Auto check-in: on open, count list places you've been at long enough; keep the
  // watched regions to the nearest list places as your list changes.
  useEffect(() => {
    const wake = () => {
      const due = processDueArrivals();
      if (due[0]) select(due[0]);
      refreshRegions(cameraCenter.current).catch(() => undefined);
    };
    wake();
    const sub = AppState.addEventListener('change', (st) => {
      if (st === 'active') wake();
    });
    return () => sub.remove();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const listSize = visits.filter((v) => v.userId === meId && v.status === 'want').length;
  useEffect(() => {
    refreshRegions(cameraCenter.current).catch(() => undefined);
  }, [listSize]);

  // Tapping "At Lucali? How is it?" opens the place (pinning it if the timer hadn't yet),
  // including when the tap is what launched the app.
  useEffect(() => {
    if (Platform.OS === 'web') return;
    const open = (r: Notifications.NotificationResponse | null) => {
      const data = r?.notification.request.content.data;
      // Your week on Pinky (data/live/push): Home.
      if (data?.type === 'weekly') return router.navigate('/home');
      const placeId = data?.placeId;
      if (typeof placeId !== 'string') return;
      // A friend sent you a place: open it. Auto check-in's nudge also pins it.
      if (data?.type !== 'send') api.arrive(placeId);
      select(placeId);
    };
    Notifications.getLastNotificationResponseAsync().then(open).catch(() => undefined);
    const sub = Notifications.addNotificationResponseReceivedListener(open);
    return () => sub.remove();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const onLongPress = useCallback((coord: LatLng) => {
    if (Platform.OS !== 'web') Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    holdHintDone();
    holdDone();
    tookOver.current = true;
    fromSearch.current = null;
    setSelectedId(null);
    searchBar.close();
    startDraft(coord);
    holdReach.current = holdReachM(zoom, coord.latitude);
    setSession((n) => n + 1);
    sheet.current?.snapToIndex(1); // 68%: the dropped pin stays visible above the form
    // Close enough that the places around your finger spread out and can be named.
    map.current?.flyTo(coord, { zoom: Math.max(zoom, 17.4), offsetY: halfOffset });
  }, [zoom, startDraft, halfOffset, holdHintDone, holdDone]);

  // Tapping a bubble opens it up: the sheet lists its places and the map flies in above
  // the sheet until they spring out (a neighborhood or micro-neighborhood goes all the way
  // to its places; a borough opens onto its neighborhoods).
  const onPressBubble = useCallback(
    (b: MergedBubble) => {
      const coords = b.memberIds.map((id) => places.get(id)?.coord).filter((c): c is LatLng => !!c);
      if (!coords.length) return;
      if (Platform.OS !== 'web') Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      setSelectedId(null);
      setOpenBubble({ name: b.name, with: b.absorbed, ids: b.memberIds });
      sheet.current?.snapToIndex(1);
      const above = screen.height * 0.48; // the map left above the half-height sheet
      const fit = zoomToFit(coords, screen.width, above - 120);
      // Just past where places appear: a little closer for one neighborhood (its name has
      // faded by then), just over the line for a bubble that folded several together.
      const floor = tier === 'borough' ? nextTierZoom(tier, BUBBLE_ZOOM) : BUBBLE_ZOOM + (b.absorbed.length ? 0.15 : 0.6);
      const zoomTo = Math.min(Math.max(fit, floor), 16.5);
      map.current?.flyTo(boundsCenter(coords), { zoom: zoomTo, offsetY: screen.height / 2 - above / 2 - 20 });
    },
    [places, tier, screen.width, screen.height],
  );

  const closeCard = useCallback((toSearch = true) => {
    setSelectedId(null);
    startDraft(null);
    if (!is3d) map.current?.setPitch(0);
    const back = fromSearch.current;
    fromSearch.current = null;
    if (back && toSearch) {
      // The search opening raises the sheet to its results (the effect on searchOpen).
      restoreFrom.current = back.from;
      searchBar.restore(back.query);
      return;
    }
    settle();
    if (backTo.current) {
      const to = backTo.current;
      backTo.current = null;
      router.navigate(to as '/home');
    }
  }, [is3d, startDraft, settle]);

  const changeLens = (l: Lens) => {
    setSelectedId(null);
    setOpenBubble(null);
    setOnly(null);
    setLens(l);
  };

  // Off a friend's map or Friends' picks, back to yours at rest: no list left up.
  const backToMine = () => {
    changeLens({ kind: 'me' });
    settle();
  };

  const fitShared = () => {
    const coords = items.filter((i) => i.role === 'both').map((i) => i.place.coord);
    if (coords.length) map.current?.fitTo(coords, { bottomInset: peek });
  };

  const snooze = () => {
    setSnoozed(true);
    setAskCard(false);
    setOffCard(false);
  };

  // Not allowed yet: explain first (the card), then the system prompt. Turned off for
  // good: the card points to Settings.
  const needLocation = (thenDrop: boolean) => {
    dropAfterAllow.current = thenDrop;
    setDropping(thenDrop);
    if (loc.status === 'undetermined' || (loc.status === 'denied' && loc.canAskAgain)) setAskCard(true);
    else setOffCard(true);
  };

  const allowLocation = async () => {
    setAskCard(false);
    const ok = await loc.request();
    if (!ok) {
      if (dropAfterAllow.current) setOffCard(true);
      return;
    }
    const f = await loc.fix();
    if (!f) return;
    if (dropAfterAllow.current) onLongPress(f.coord);
    else map.current?.flyTo(f.coord, { zoom: HOME_ZOOM });
  };

  const locate = async () => {
    if (loc.status !== 'granted') return needLocation(false);
    const f = await loc.fix();
    if (f) map.current?.flyTo(f.coord, { zoom: Math.max(zoom, HOME_ZOOM), pitch: is3d ? 55 : 0 });
  };

  // Tap the Map tab while you're on the map: back to where you are (Robert, Oct 22, 2026).
  const navigation = useNavigation();
  const locateRef = useRef(locate);
  useEffect(() => {
    locateRef.current = locate;
  });
  useEffect(
    () =>
      navigation.addListener('tabPress' as never, () => {
        if (navigation.isFocused()) void locateRef.current();
      }),
    [navigation],
  );

  const askable = loc.status === 'undetermined' || (loc.status === 'denied' && loc.canAskAgain);
  const needsIt = !snoozed && (loc.status === 'undetermined' || loc.status === 'denied');
  const locCard: 'ask' | 'off' | null = offCard ? 'off' : askCard ? 'ask' : needsIt ? (askable ? 'ask' : 'off') : null;

  const titleNeighborhood = neighborhoodById(focusHoodId ?? hoodId ?? '');
  const hoodCount = items.filter((i) => i.role !== 'context' && scope.has(i.place.neighborhoodId)).length;
  const noun = lens.kind === 'me' ? (hoodCount === 1 ? 'place of yours' : 'of your places') : hoodCount === 1 ? 'place' : 'places';

  const mode = draft ? 'add' : preview ? 'preview' : selectedId ? 'place' : paywall ? 'plus' : ask ? 'ask' : listFrom ? 'list' : query.trim() ? 'search' : openBubble ? 'bubble' : 'lens';
  // The tab bar's search is open with nothing typed yet (SearchStarters).
  const starting = searchOpen && mode === 'lens';

  // Your places in view right now (what the pulled-up sheet lists).
  const inView = useMemo(() => {
    const half = longitudeDeltaForZoom(zoom, screen.width) / 2;
    const halfLat = half * (screen.height / screen.width) * 0.75;
    return items.filter(
      (i) => Math.abs(i.place.coord.longitude - viewCenter.longitude) < half && Math.abs(i.place.coord.latitude - viewCenter.latitude) < halfLat,
    );
  }, [items, zoom, viewCenter, screen.width, screen.height]);

  // Anything opened in the sheet (a place, your list, Ask, a search) raises it to fit. At rest
  // there's no sheet at all, not even its handle: a handle was a hidden swipe (Robert's TestFlight
  // feedback, Dec 8, 2026). A friend's map or Friends' picks open their list from a "See the
  // list" chip instead.
  const sheetAt = useRef(startAt);
  useEffect(() => {
    sheetAt.current = sheetIndex;
  }, [sheetIndex]);
  // Whatever was open is gone (closed, or swiped down to the handle) and you're back on a map:
  // the sheet goes too. Asked again when a swipe lands (onChange), since a close asked while the
  // swipe is still animating is dropped.
  const atRest = useRef(false);
  useEffect(() => {
    atRest.current = mode === 'lens' && !searchOpen;
    if (atRest.current && sheetAt.current === 0) sheet.current?.close();
  }, [mode, lens.kind, searchOpen]);
  // Hidden only while the sheet is really all the way down, read from where it is rather than from
  // its callbacks: sent back up mid-close, gorhom reports neither the rise nor the landing.
  const sheetPos = useSharedValue(startAt);
  const [closed, setClosed] = useState(startAt < 0);
  useAnimatedReaction(
    () => sheetPos.value <= -0.99,
    (now, before) => {
      if (now !== before) scheduleOnRN(setClosed, now);
    },
  );
  const onSheetChange = useCallback((i: number) => {
    setSheetIndex(i);
    if (i === 0 && atRest.current) sheet.current?.close();
  }, []);
  useEffect(() => {
    if (mode === 'lens' || mode === 'search') return;
    const raise = () => {
      if (sheetAt.current <= 0) sheet.current?.snapToIndex(1);
    };
    raise();
    // The first time the map mounts (a place opened from Home), the sheet isn't laid out yet
    // and ignores the first ask: ask again until it is.
    return askAgain(raise);
    // Only when what's open changes, not when you drag the sheet.
  }, [mode]);
  // The assistant's picks as named dots on the map (matched to your places when they're yours).
  const askGhosts = useMemo(
    () =>
      askPicks.map((pk, i) => ({
        id: pk.poi_id ?? `ask:${i}:${pk.name}`,
        name: pk.name,
        category: pk.category,
        coord: { latitude: pk.lat, longitude: pk.lng },
        distanceM: 0,
        placeId: matchPick(s, pk)?.id,
      })),
    [askPicks, s],
  );
  // AI search is Pinky+: a few free plans, then the paywall.
  const openAsk = (question?: string) => {
    if (!PLUS_ON) return;
    Keyboard.dismiss();
    searchBar.close();
    if (question && !plus.canPlan()) {
      setPaywall({ query: question });
      sheet.current?.snapToIndex(2);
      return;
    }
    setPaywall(null);
    setAskPicks([]);
    setAsk({ question, key: Date.now(), near: cameraCenter.current });
    sheet.current?.snapToIndex(1);
  };
  // Picking what's here moves the pin to that place's own coordinates; the map follows, so
  // you see the pin settle on the real spot above the sheet.
  const pick = (poi: Poi | null) => {
    setPicked(poi);
    if (poi) map.current?.flyTo(poi.coord, { offsetY: halfOffset });
  };
  // The dropped pin glides onto the place you pick, then a tick says it's locked on.
  const draftShown = useGlide(picked?.coord ?? draft, draft, () => {
    if (Platform.OS !== 'web') Haptics.selectionAsync();
  });
  const closePaywall = () => {
    setPaywall(null);
    settle();
  };
  const closeAsk = () => {
    setAsk(null);
    setAskPicks([]);
    settle();
  };
  const closeList = () => {
    setListFrom(null);
    sheet.current?.snapToIndex(1);
  };
  const closeBubble = () => {
    setOpenBubble(null);
    settle();
  };
  // What the open sheet's X does; the left-edge swipe does the same (SwipeBack).
  // Searching goes back to the map; a friend's map (or the NYC or friends view) goes back to yours.
  const canGoBack =
    starting ||
    mode === 'add' || mode === 'preview' || mode === 'place' || mode === 'plus' || mode === 'ask' || mode === 'list' || mode === 'bubble' || mode === 'search' || (mode === 'lens' && lens.kind !== 'me');
  const goBack = () => {
    if (mode === 'search' || starting) searchBar.close();
    else if (mode === 'lens') backToMine();
    else if (mode === 'add' || mode === 'preview' || mode === 'place') closeCard();
    else if (mode === 'plus') closePaywall();
    else if (mode === 'ask') closeAsk();
    else if (mode === 'list') closeList();
    else if (mode === 'bubble') closeBubble();
  };
  // Swiping the sheet all the way down puts away what it had open, as its X does: the sheet comes
  // to rest on its handle, never on a sliver of card (Robert, Dec 2 and Dec 8, 2026). It closes on
  // release, so the card is already gone as the sheet settles; a card from search goes back to
  // the results. A short drag snaps back (gorhom), and dragging between half and full never
  // closes. Adding keeps its draft (the X stays right there), and a plan stays open under the
  // handle with its picks on the map. Read through a ref: gorhom calls onAnimate from the
  // render before, and closing from a stale mode would undo what just opened.
  const swipe = useRef<() => void>(() => undefined);
  useEffect(() => {
    swipe.current = () => {
      if (mode === 'place' || mode === 'preview') closeCard();
      else if (mode === 'search' || starting) searchBar.close();
      else if (mode === 'list') setListFrom(null);
      else if (mode === 'bubble') setOpenBubble(null);
      else if (mode === 'plus') setPaywall(null);
    };
  });
  const swipedDown = () => swipe.current();
  const person = lens.kind === 'person' ? people.find((x) => x.id === lens.id) : undefined;

  // The tab bar's search opened: whatever the sheet had open makes way and the sheet rises for
  // the results. Closed with nothing else open, the sheet goes back down.
  useEffect(() => {
    if (searchOpen) {
      // Back from a card: the results are ranked from where they were, not from the card's place.
      const near = restoreFrom.current ?? cameraCenter.current;
      restoreFrom.current = null;
      setSearchFrom(near);
      fromSearch.current = null;
      backTo.current = null;
      setSelectedId(null);
      startDraft(null);
      setAsk(null);
      setAskPicks([]);
      setPaywall(null);
      setListFrom(null);
      setOpenBubble(null);
      sheet.current?.snapToIndex(2);
      // Opened from another tab the first time the map mounts, the sheet isn't laid out yet and
      // ignores the first ask (Dec 8: once at 350 ms wasn't always late enough): ask again until
      // it's up. Put away in the meantime (a swipe down closes the search), it stays down.
      return askAgain(() => {
        if (searchBar.get().open && sheetAt.current <= 0) sheet.current?.snapToIndex(2);
      });
    }
    if (mode === 'lens') settle();
    // Only when the search opens or closes; `mode` is read as it is right then.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchOpen]);
  // A friend from search: their page, as on the Friends tab.
  const openFriend = (id: string) => {
    searchBar.close();
    router.push({ pathname: '/friend/[id]', params: { id } });
  };
  const renderAddFooter = useCallback(
    (props: BottomSheetFooterProps) => (
      <BottomSheetFooter {...props}>{addBar && <AddFooter bar={addBar} />}</BottomSheetFooter>
    ),
    [addBar],
  );

  // A friend's map: their places in their score colors, places you both went ringed in
  // ink, the camera fitted to all of them, and the title says whose map it is.
  const showPerson = (id: string, fit = true) => {
    Keyboard.dismiss();
    searchBar.close();
    setListFrom(null);
    setAsk(null);
    changeLens({ kind: 'person', id });
    sheet.current?.close();
    if (!fit) return;
    const coords = visits
      .filter((v) => v.userId === id && v.status === 'been')
      .map((v) => places.get(v.placeId)?.coord)
      .filter((c): c is LatLng => !!c);
    if (coords.length) map.current?.fitTo(coords, { bottomInset: peek + 20 });
  };
  const theirCount = person ? visits.filter((v) => v.userId === person.id && v.status === 'been').length : 0;
  const bothCount = person ? items.filter((i) => i.role === 'both').length : 0;
  const title = person
    ? { name: `${person.name}’s map`, sub: `${count(theirCount, 'place')} · ${bothCount} you’ve both been`, onClose: backToMine, closeLabel: 'Back to your map' }
    : lens.kind === 'picks'
      ? { name: 'Friends’ picks', sub: `${count(picks.length, 'place')} friends loved`, onClose: backToMine, closeLabel: 'Back to your map' }
      : { name: scope.name, sub: hoodCount > 0 ? `${hoodCount} ${noun}` : scope.borough };

  // Friends' picks: the map shows what friends loved that you haven't been to, the nearest few
  // in view, and the sheet lists them nearest first.
  const showPicks = () => {
    Keyboard.dismiss();
    searchBar.close();
    setListFrom(null);
    setOpenBubble(null);
    changeLens({ kind: 'picks' });
    sheet.current?.snapToIndex(1);
    const near = friendsPicks(meId, visits, places, cameraCenter.current).slice(0, 6).map((pk) => pk.place.coord);
    if (near.length) map.current?.fitTo(near, { bottomInset: Math.round(screen.height * 0.52) });
  };

  // Arriving from Home or Friends: open a place, lay a friend's map over yours, open your
  // list, ask, or fly to a neighborhood.
  useMapRequests((r) => {
    if (r.person) showPerson(r.person, !r.place);
    if (r.place) {
      select(r.place);
      if (r.back) backTo.current = '/home';
    } else if (r.list) {
      setListFrom(cameraCenter.current);
      sheet.current?.snapToIndex(1);
    } else if (r.ask) openAsk(typeof r.ask === 'string' ? r.ask : undefined);
    else if (r.add) onLongPress(r.add);
    else if (r.only) {
      changeLens({ kind: 'me' });
      settle();
      setOnly(new Set(r.only));
      const coords = r.only.map((id) => places.get(id)?.coord).filter((c): c is LatLng => !!c);
      if (coords.length === 1) map.current?.flyTo(coords[0], { zoom: 16 });
      else if (coords.length) map.current?.fitTo(coords, { bottomInset: peek + 20 });
    }
    else if (r.hood) {
      const n = neighborhoodById(r.hood);
      if (n) map.current?.flyTo(n.center, { zoom: BUBBLE_ZOOM + 0.6, offsetY: peek / 2 - 40 });
    }
  });

  return (
    <View style={[styles.root, { backgroundColor: p.bg }]}>
      <PlacesMap
        ref={map}
        palette={p}
        layer={layer}
        draftPin={draftShown}
        // Places already on your map have their own marker; don't name them twice.
        ghosts={
          preview
            ? [preview]
            : draft
            ? (nearby ?? []).filter((g) => !g.placeId || !visits.some((v) => v.userId === meId && v.placeId === g.placeId))
            : mode === 'ask'
              ? askGhosts
              : []
        }
        pickedGhostId={preview?.id ?? picked?.id ?? null}
        onPressGhost={(poi) => {
          if (draft) return pick(picked?.id === poi.id ? null : poi);
          // An assistant pick: open it if it's yours, otherwise start adding it.
          if (poi.placeId) return select(poi.placeId);
          startDraft(poi.coord, poi);
          setSession((n) => n + 1);
          sheet.current?.snapToIndex(1);
          map.current?.flyTo(poi.coord, { zoom: 17.2, offsetY: halfOffset });
        }}
        initialCamera={FALLBACK}
        myLocation={loc.here}
        onCamera={onCamera}
        onLongPress={onLongPress}
        onPressPlace={select}
        onPressBubble={onPressBubble}
        onPressMap={() => {
          if (selectedId) closeCard(false);
        }}
        onDraftMoved={startDraft}
      />

      <TopFade />
      <NeighborhoodTitle {...title} />
      {only && lens.kind === 'me' && mode === 'lens' && sheetIndex <= 0 && !searchOpen && (
        <PicksChip label="From Home · Show all" count={only.size} faces={[]} a11y="Showing the places you filtered on Home. Tap to show all your places" onPress={() => setOnly(null)} />
      )}
      {!only && lens.kind === 'me' && mode === 'lens' && sheetIndex <= 0 && !searchOpen && picks.length > 0 && (
        <PicksChip count={picks.length} faces={pickFaces} onPress={showPicks} />
      )}
      {lens.kind !== 'me' && mode === 'lens' && sheetIndex <= 0 && !searchOpen && (
        <PicksChip
          label="See the list"
          count={person ? theirCount : picks.length}
          faces={person ? [person] : pickFaces}
          a11y={person ? `See ${person.name}'s places as a list` : "See Friends' picks as a list"}
          onPress={() => sheet.current?.snapToIndex(1)}
        />
      )}
      {/* Drop a pin where you're standing; press-and-hold anywhere does the same at your finger. */}
      {/* Only on your own map: arriving on a friend's map (an invite) or Friends' picks, let them look first. */}
      {showGuide && lens.kind === 'me' && sheetIndex <= 0 && !searchOpen && !draft && !selectedId && !locCard && <MapGuide bottom={peek + 12} onDone={holdHintDone} />}
      {showHold && !showGuide && lens.kind === 'me' && sheetIndex <= 0 && !searchOpen && !draft && !selectedId && !locCard && <HoldHint bottom={peek + 12} onDone={holdDone} />}
      {sheetIndex <= 0 && !searchOpen && !draft && !selectedId && locCard && (
        <LocationCard
          variant={locCard}
          dropping={dropping}
          bottom={peek + 12}
          onAllow={allowLocation}
          onSecondary={() => {
            snooze();
            if (dropAfterAllow.current) onLongPress(cameraCenter.current);
          }}
        />
      )}
      <MapControls
        is3d={is3d}
        onLocate={locate}
        onToggle3d={() => {
          setIs3d((v) => !v);
          map.current?.setPitch(is3d ? 0 : 58);
        }}
      />

      <BottomSheet
        ref={sheet}
        // Search opened from another tab mounts the map with its results up (gorhom applies the
        // starting index once it has measured itself, where a snap before then is dropped).
        index={startAt}
        snapPoints={snapPoints}
        bottomInset={tabBar}
        onChange={onSheetChange}
        // Follow where the sheet is heading, not only where it lands, so the Save bar leaves as
        // soon as you let go of a swipe down.
        animatedIndex={sheetPos}
        onAnimate={(from, to) => {
          setSheetIndex(to);
          if (from > 0 && to === 0) swipedDown();
        }}
        enableDynamicSizing={false}
        animateOnMount={false}
        keyboardBehavior="extend"
        keyboardBlurBehavior="restore"
        android_keyboardInputMode="adjustResize"
        backgroundComponent={SheetBackground}
        handleIndicatorStyle={{ backgroundColor: p.ink3, width: 40 }}
        handleStyle={styles.handle}
        // Closed, it waits behind the tab bar: unseen (its shadow too) and not something to drag up.
        style={styles.sheetShadow}
        // On the outer container: the sheet's body forces its own opacity back to 1.
        containerStyle={closed ? styles.gone : undefined}
        enableHandlePanningGesture={!closed}
        enableContentPanningGesture={!closed}
        // Adding: the Save bar rides only on the raised sheet. Swiped down, it gets out of the
        // way so the X is right there (Robert, Oct 12, 2026).
        footerComponent={mode === 'add' && addBar && sheetIndex > 0 ? renderAddFooter : undefined}
      >
        <BottomSheetScrollView
          contentContainerStyle={{ paddingBottom: mode === 'add' ? 120 : 40 }}
          keyboardShouldPersistTaps="handled"
          onScroll={GLASS_CHROME ? onSheetScroll : undefined}
        >
          {/* Search open, nothing typed yet: friends, lists, recent searches and ways in. */}
          {starting && (
            <SearchStarters
              s={s}
              onPick={searchBar.setQuery}
              onPerson={openFriend}
              onList={(id) => {
                searchBar.close();
                router.push({ pathname: '/list/[id]', params: { id } });
              }}
            />
          )}
          {mode === 'add' && draft && (
            <AddPlace
              key={session}
              s={s}
              coord={draft}
              nearby={nearby}
              lookFailed={lookFailed}
              onRetryLook={() => {
                setNearby(null);
                setLookTry((n) => n + 1);
              }}
              picked={picked}
              onPick={pick}
              onCancel={closeCard}
              onBar={setAddBar}
              onWrite={() => sheet.current?.snapToIndex(2)}
              onSaved={(id) => {
                startDraft(null);
                setLens({ kind: 'me' });
                setSelectedId(id);
                sheet.current?.snapToIndex(1);
              }}
            />
          )}
          {mode === 'preview' && preview && (
            <LedgerCard
              key={preview.id}
              s={s}
              placeId={preview.id}
              poi={preview}
              onClose={closeCard}
              onPinned={(id) => {
                setPreview(null);
                setLens({ kind: 'me' });
                setSelectedId(id);
                sheet.current?.snapToIndex(1);
              }}
            />
          )}
          {mode === 'place' && selectedId && <PlaceCardAny key={selectedId} s={s} placeId={selectedId} onClose={closeCard} />}
          {/* A pasted link (a TikTok, an Instagram post, a maps link): save the place it's about
              (app/save.tsx). Works until the share sheet's "Save to Pinky" ships. */}
          {mode === 'search' && /https?:\/\//i.test(query) && (
            <Pressable
              onPress={() => {
                Keyboard.dismiss();
                const text = query.trim();
                searchBar.close();
                router.push({ pathname: '/save', params: { text } });
              }}
              style={({ pressed }) => [styles.askRow, { backgroundColor: p.fill, opacity: pressed ? 0.7 : 1 }]}
              accessibilityRole="button"
            >
              <Icon name="bookmark-plus-outline" size={19} color={p.ink} />
              <View style={{ flex: 1 }}>
                <Text style={[styles.askRowText, { color: p.ink }]}>Save from this link</Text>
                <Text style={[styles.askRowQuery, { color: p.ink2 }]} numberOfLines={1}>
                  {(() => {
                    const src = sourceOf(query.match(/https?:\/\/\S+/i)?.[0]);
                    return src === 'web' || src === 'text' ? 'Find the place it’s about' : `The place from ${sourceLabel(src)}`;
                  })()}
                </Text>
              </View>
            </Pressable>
          )}
          {/* A request, not a name: offer to plan it (Pinky+). */}
          {PLUS_ON && mode === 'search' && looksLikeQuestion(query) && !/https?:\/\//i.test(query) && (
            <Pressable onPress={() => openAsk(query)} style={({ pressed }) => [styles.askRow, { backgroundColor: p.fill, opacity: pressed ? 0.7 : 1 }]}>
              <Icon name="creation" size={19} color={p.ink} />
              <View style={{ flex: 1 }}>
                <Text style={[styles.askRowText, { color: p.ink }]}>Plan this</Text>
                <Text style={[styles.askRowQuery, { color: p.ink2 }]} numberOfLines={2}>
                  “{query.trim()}”
                </Text>
              </View>
              <Text style={[styles.askRowTag, { color: p.ink3 }]}>{PAYWALL_ON ? 'PINKY+' : 'AI'}</Text>
            </Pressable>
          )}
          {/* Search open and empty: show what asking can do. */}
          {PLUS_ON && starting && (
            <Pressable
              onPress={() => openAsk('Italian in the West Village, $75 a person for two drinks and an entrée')}
              style={({ pressed }) => [styles.askRow, { backgroundColor: p.fill, opacity: pressed ? 0.7 : 1 }]}
            >
              <Icon name="creation" size={19} color={p.ink} />
              <View style={{ flex: 1 }}>
                <Text style={[styles.askRowText, { color: p.ink }]}>Or ask for exactly what you want</Text>
                <Text style={[styles.askRowQuery, { color: p.ink2 }]} numberOfLines={2}>
                  “Italian in the West Village, $75 a person for two drinks and an entrée”
                </Text>
              </View>
              <Text style={[styles.askRowTag, { color: p.ink3 }]}>{PAYWALL_ON ? 'PINKY+' : 'AI'}</Text>
            </Pressable>
          )}
          {mode === 'plus' && paywall && (
            <Paywall
              query={paywall.query}
              onClose={closePaywall}
              onContinue={() => {
                const q = paywall.query;
                setPaywall(null);
                openAsk(q);
              }}
            />
          )}
          {mode === 'ask' && ask && (
            <AskPanel
              key={ask.key}
              s={s}
              near={ask.near}
              here={loc.status === 'granted' ? loc.here : null}
              neighborhood={titleNeighborhood?.name ?? null}
              initialQuestion={ask.question}
              onPicks={(picks) => {
                setAskPicks(picks);
                const coords = picks.map((pk) => ({ latitude: pk.lat, longitude: pk.lng }));
                if (coords.length) map.current?.fitTo(coords, { bottomInset: Math.round(screen.height * 0.52) });
              }}
              onShow={(pk, place) => {
                if (place) return select(place.id);
                map.current?.flyTo({ latitude: pk.lat, longitude: pk.lng }, { zoom: 16.4, offsetY: halfOffset });
              }}
              onPaywall={(q) => {
                setAsk(null);
                setAskPicks([]);
                setPaywall({ query: q });
                sheet.current?.snapToIndex(2);
              }}
              onClose={closeAsk}
            />
          )}
          {mode === 'search' && !/https?:\/\//i.test(query) && (
            <SearchResults
              s={s}
              query={query}
              near={searchFrom}
              me={loc.status === 'granted' ? loc.here : null}
              onSelect={(id) => {
                rememberSearch(query);
                const back = { query, from: searchFrom };
                searchBar.close();
                select(id);
                fromSearch.current = back;
              }}
              onSelectPerson={openFriend}
              onChangeQuery={searchBar.setQuery}
              onPickCity={(poi) => {
                Keyboard.dismiss();
                rememberSearch(query);
                const back = { query, from: searchFrom };
                searchBar.close();
                // Already on your map (or a friend's) under another spelling: open that card.
                const mine = new Set(visits.filter((v) => v.userId === meId).map((v) => v.placeId));
                const known = [...places.values()].filter((pl) => samePlace(pl, poi)).sort((a, b) => Number(mine.has(b.id)) - Number(mine.has(a.id)));
                if (known[0]) {
                  select(known[0].id);
                  fromSearch.current = back;
                  return;
                }
                // New to you: a card like the place card, with "Been?" and "Add to your list".
                tookOver.current = true;
                setSelectedId(null);
                startDraft(null);
                setPreview({ ...poi, distanceM: 0 });
                fromSearch.current = back;
                sheet.current?.snapToIndex(1);
                map.current?.flyTo(poi.coord, { zoom: 17.2, offsetY: halfOffset });
              }}
            />
          )}
          {mode === 'lens' && !starting && lens.kind === 'me' && sheetIndex > 0 && (
            <InViewPanel
              s={s}
              title={scope.name}
              items={inView}
              onSelect={select}
              onOpenList={() => {
                setListFrom(cameraCenter.current);
                sheet.current?.snapToIndex(1);
              }}
            />
          )}
          {mode === 'list' && listFrom && (
            <ListPanel
              s={s}
              from={listFrom}
              onSelect={select}
              onClose={closeList}
            />
          )}
          {mode === 'bubble' && openBubble && (
            <HoodPanel
              s={s}
              name={openBubble.name}
              alsoIn={openBubble.with}
              items={items.filter((i) => openBubble.ids.includes(i.place.id))}
              noun={noun}
              onSelect={select}
              onClose={closeBubble}
            />
          )}
          {mode === 'lens' && !starting && lens.kind === 'friends' && <FriendsPanel s={s} items={items} onSelect={select} />}
          {mode === 'lens' && !starting && lens.kind === 'nyc' && <NycPanel items={items} neighborhoodId={hoodId} onSelect={select} />}
          {mode === 'lens' && !starting && lens.kind === 'picks' && <PicksPanel s={s} picks={picks} onSelect={select} />}
          {mode === 'lens' && !starting && person && <PersonPanel s={s} person={person} items={items} onSelect={select} onFitShared={fitShared} />}
        </BottomSheetScrollView>
        {/* What scrolls up under the search field or the handle dissolves
            instead of being cut flat. */}
        {GLASS_CHROME && sheetScrolled && (
          <Feather edge="top" height={22} style={{ top: 0 }} />
        )}
      </BottomSheet>
      {canGoBack && <SwipeBack onBack={goBack} bottom={tabBar} />}
    </View>
  );
}

/** The sheet's glass. A stable component, so the blur isn't remounted on every render. */
function SheetBackground({ style }: { style?: StyleProp<ViewStyle> }) {
  return <Glass style={[style, { borderRadius: 28 }]} intensity={80} />;
}

// Resting, the sheet is just its handle, sitting right on the tab bar (Robert, Oct 12, 2026: as
// far down as possible, no wasted space). Search moved into the tab bar on Dec 5, 2026, so the
// resting sheet is a strip you pull up for what's in view.
/** Ask the sheet again while the map finishes mounting: gorhom ignores a snap until it has
 *  measured itself, which on a cold start can take a few seconds. `ask` checks whether it's
 *  still wanted, so asking after it took is a no-op. Returns the cleanup. */
function askAgain(ask: () => void): () => void {
  let tries = 0;
  const timer = setInterval(() => {
    ask();
    if (++tries >= 16) clearInterval(timer);
  }, 250);
  return () => clearInterval(timer);
}

const HANDLE_H = 10;
const SHEET_PEEK = HANDLE_H + 18;

const styles = StyleSheet.create({
  root: { flex: 1 },
  gone: { opacity: 0 },
  sheetShadow: { shadowColor: '#000', shadowOpacity: 0.18, shadowRadius: 20, shadowOffset: { width: 0, height: -4 }, elevation: 12 },
  // 3 + 4 px indicator + 3 (HANDLE_H): the slimmest handle that still reads as one.
  handle: { paddingVertical: 3 },
  askRow: { flexDirection: 'row', alignItems: 'center', gap: 12, marginHorizontal: 14, marginBottom: 6, padding: 14, borderRadius: radius.md },
  askRowText: { fontSize: 15.5 },
  askRowQuery: { ...fonts.quote, fontSize: 15, lineHeight: 20, marginTop: 2 },
  askRowTag: { fontSize: 10.5, letterSpacing: 1.1 },
});
