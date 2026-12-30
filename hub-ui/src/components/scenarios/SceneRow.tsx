// The scenes of the open scenario beside it, each as it stands at first, with the one it is in marked. To look at, not to press: a scene begins
// where the story leads into it.
import { useEffect, useRef } from 'react';
import { t } from '../../i18n';
import { FRAME_FOCUS } from '../../frame/frameStyle';
import { placesOf, type ScenarioDoc } from './engine';
import type { Looks } from './looks';
import { PlaceStill } from './PlaceStill';
import { ratioOf } from './scenarioView';

/** On a phone a row to push sideways, beside a running scenario a column as high as that is */
export function SceneRow({ doc, looks, now }: { doc: ScenarioDoc; looks: Looks | null; now: string }) {
  const L = t().scenarios.scenes;
  const row = useRef<HTMLOListElement>(null);
  // follows the story inside its own box — the page does not move
  useEffect(() => {
    const box = row.current;
    const el = box?.querySelector<HTMLElement>('[aria-current]');
    if (!box || !el) return;
    const [a, b] = [el.getBoundingClientRect(), box.getBoundingClientRect()];
    if (a.top < b.top || a.bottom > b.bottom) box.scrollTop += (a.top + a.bottom - b.top - b.bottom) / 2;
    if (a.left < b.left || a.right > b.right) box.scrollLeft += (a.left + a.right - b.left - b.right) / 2;
  }, [now]);
  return (
    <ol
      ref={row}
      aria-label={doc.kind === 'game' ? L.scenes : L.screens}
      // it scrolls, so the keyboard has to get to it
      tabIndex={0}
      className={`flex gap-2.5 overflow-x-auto @min-[48rem]/play:absolute @min-[48rem]/play:inset-0 @min-[48rem]/play:flex-col @min-[48rem]/play:overflow-x-hidden @min-[48rem]/play:overflow-y-auto rounded-md ${FRAME_FOCUS}`}
    >
      {placesOf(doc).map((p, i) => (
        <li
          key={p.id}
          aria-current={p.id === now ? 'true' : undefined}
          className={`flex-none w-32 @min-[48rem]/play:w-full rounded-md overflow-clip border bg-frame-surface ${p.id === now ? 'border-accent' : 'border-frame-line'}`}
        >
          <PlaceStill doc={doc} looks={looks} place={p.id} ratio={ratioOf(doc)} />
          <p className={`px-2 py-1 truncate text-[13px] leading-5 ${p.id === now ? 'font-bold text-frame-strong' : 'text-frame-secondary'}`}>
            {i + 1} {p.name ?? p.id}
          </p>
        </li>
      ))}
    </ol>
  );
}
