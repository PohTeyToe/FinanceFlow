import { useEffect, useMemo, useRef, useState } from 'react';
import { days, duration, playbackDay, restDays, type Tide } from '../bank/tides';

const last = days - 1;
const motion = window.matchMedia?.('(prefers-reduced-motion: reduce)');
// A first visit belongs to this document, independently of other tabs.
let visited = false;
let dragged = false;
type Shortcut = 'Lowest' | 'Highest' | 'Today';

export default function useTidePlayback(tide: Tide, ready: boolean) {
  const stops = useMemo(() => restDays(tide), [tide]);
  const [shortcut, setShortcut] = useState<Shortcut>();
  const [showHint, setShowHint] = useState(!dragged);
  const [reduced, setReduced] = useState(!!motion?.matches);
  const [mode, setMode] = useState<'playing' | 'paused' | 'idle'>(visited || reduced ? 'idle' : 'playing');
  const playing = mode === 'playing';
  const [index, setIndex] = useState(playing ? 0 : last);
  const elapsed = useRef(0);

  function drag() {
    if (dragged) return;
    dragged = true;
    setShowHint(false);
  }

  function select(day: number, chosen?: Shortcut) {
    setShortcut(chosen);
    setMode('idle');
    setIndex(day);
  }

  function toggle() {
    if (mode === 'idle') {
      setShortcut(undefined);
      elapsed.current = 0;
      setIndex(0);
    }
    setMode(playing ? 'paused' : 'playing');
  }

  useEffect(() => {
    visited = true;
    const change = () => {
      setReduced(!!motion?.matches);
      if (motion?.matches) select(last);
    };
    motion?.addEventListener('change', change);
    return () => motion?.removeEventListener('change', change);
  }, []);

  useEffect(() => {
    if (!playing) return;
    const stop = () => ready ? setMode('idle') : select(last);
    window.addEventListener('keydown', stop);
    let frame = 0;
    let previous: number | undefined;
    function advance(now: number) {
      if (document.hidden) return;
      elapsed.current += now - (previous ?? now);
      previous = now;
      if (elapsed.current >= duration) return select(last);
      setIndex(playbackDay(elapsed.current, stops));
      frame = requestAnimationFrame(advance);
    }
    function resume() {
      cancelAnimationFrame(frame);
      previous = undefined;
      if (ready && !document.hidden) frame = requestAnimationFrame(advance);
    }
    resume();
    document.addEventListener('visibilitychange', resume);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener('visibilitychange', resume);
      window.removeEventListener('keydown', stop);
    };
  }, [playing, ready, stops]);

  const event = mode !== 'idle' && stops.includes(index) ? tide[index].event : undefined;
  const hint = showHint && !playing && index === last;
  return { index, select, playing, reduced, toggle, paused: mode === 'paused', event, hint, drag,
    active: shortcut ?? (index === last ? 'Today' : undefined) };
}
