// The dropped pin glides to where it should be: when you pick a place from "What's here?", the
// pin travels from your finger to that place's true coordinates, so you see it lock onto the
// real spot before you save (Robert, Oct 12, 2026). A new press (a new `press`) jumps; picking
// or unpicking glides.
import { useEffect, useRef, useState } from 'react';

import type { LatLng } from '@/lib/types';

const MS = 520;
const ease = (t: number) => 1 - (1 - t) ** 3;

export function useGlide(target: LatLng | null, press: LatLng | null, onSettle?: () => void): LatLng | null {
  const [shown, setShown] = useState<LatLng | null>(target);
  const from = useRef<LatLng | null>(target);
  const lastPress = useRef<LatLng | null>(press);
  const settle = useRef(onSettle);
  useEffect(() => {
    settle.current = onSettle;
  });

  useEffect(() => {
    const start = from.current;
    const pressed = press !== lastPress.current;
    lastPress.current = press;
    // A fresh press, nothing to glide from, or nothing to show: go straight there.
    if (pressed || !target || !start) {
      from.current = target;
      setShown(target);
      return;
    }
    if (start.latitude === target.latitude && start.longitude === target.longitude) return;
    const t0 = Date.now();
    let frame = 0;
    const step = () => {
      const t = Math.min(1, (Date.now() - t0) / MS);
      const k = ease(t);
      const at = { latitude: start.latitude + (target.latitude - start.latitude) * k, longitude: start.longitude + (target.longitude - start.longitude) * k };
      from.current = at;
      setShown(at);
      if (t < 1) frame = requestAnimationFrame(step);
      else settle.current?.();
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [target?.latitude, target?.longitude, press]); // eslint-disable-line react-hooks/exhaustive-deps

  return shown;
}
