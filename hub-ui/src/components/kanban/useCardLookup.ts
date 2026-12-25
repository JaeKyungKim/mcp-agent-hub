// Finds a kanban card by its number, whatever its workspace and board (GET /kanban/cards/:id) — the search of the board list, the
// search of a board for a number that is not on it, and the address `#/kanban/<card>`. Waits a moment while a person types.
import { useEffect, useState } from 'react';
import axios from 'axios';
import { API } from './kanbanStyle';
import { hashForPlace, type CardLookup, type CardPlace } from './kanbanView';

const TYPING_MS = 200;

/** `no` null = nothing to look for. An answer for a number that is not asked for any more is dropped. */
export function useCardLookup(no: number | null, waitMs = TYPING_MS): CardLookup | null {
  const [answer, setAnswer] = useState<CardLookup | null>(null);
  useEffect(() => {
    if (no === null) return;
    const stop = new AbortController();
    const timer = setTimeout(() => {
      axios
        .get<CardPlace>(`${API}/kanban/cards/${no}`, { signal: stop.signal })
        .then((r) => setAnswer({ no, state: 'found', place: r.data }))
        .catch((e: unknown) => {
          if (stop.signal.aborted) return;
          setAnswer({ no, state: axios.isAxiosError(e) && e.response?.status === 404 ? 'none' : 'failed' });
        });
    }, waitMs);
    return () => {
      clearTimeout(timer);
      stop.abort();
    };
  }, [no, waitMs]);
  if (no === null) return null;
  return answer?.no === no ? answer : { no, state: 'asking' };
}

/** Enter in a search box opens the card that was found — or runs `here`, for a number that is a card of the open board (not while
 *  a Korean syllable is being put together). */
export function openOnEnter(look: CardLookup | null | undefined, here?: (() => void) | null) {
  return (e: { key: string; nativeEvent: { isComposing: boolean } }) => {
    if (e.key !== 'Enter' || e.nativeEvent.isComposing) return;
    const href = look?.state === 'found' ? hashForPlace(look.place) : null;
    if (href) window.location.hash = href;
    else if (!look) here?.();
  };
}
