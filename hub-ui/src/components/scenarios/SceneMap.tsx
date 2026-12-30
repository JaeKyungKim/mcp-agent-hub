// The map of a scenario: its scenes with a line for every way from one to another and, on the line, what takes a person there. Made from the
// document (mapView.ts) — nobody draws it. A screen reader gets the same as a list.
import { useId, useMemo } from 'react';
import { t } from '../../i18n';
import { lang } from '../../i18n/state';
import { FRAME_FOCUS } from '../../frame/frameStyle';
import { useWidth } from '../../hooks/useWidth';
import { links, placesOf, tell, type ScenarioDoc } from './engine';
import type { Looks } from './looks';
import { drawMap, NAME, rounded } from './mapView';
import { PlaceStill } from './PlaceStill';
import { ratioOf } from './scenarioView';

/** Narrower than this the map goes down */
const DESK = 700;

export function SceneMap({ doc, looks }: { doc: ScenarioDoc; looks: Looks | null }) {
  const L = t().scenarios.map;
  const spoken = lang();
  const [box, width] = useWidth<HTMLDivElement>(1160);
  const down = width < DESK;
  const map = useMemo(() => drawMap(doc, { down, room: width, ratio: ratioOf(doc), say: (by) => tell(by, spoken) }), [doc, down, width, spoken]);
  const arrow = useId();
  const game = doc.kind === 'game';
  return (
    <section aria-label={t().scenarios.ways.map} className="px-4 md:px-6 pb-10 flex flex-col gap-4">
      <p className="max-w-[80ch] text-sm leading-[22px] text-frame-muted break-keep">
        {game ? L.game : L.app}
        {!game && doc.device === 'hub' && ` ${L.menu}`}
      </p>
      <div ref={box}>
        <div role="group" aria-label={L.picture} tabIndex={map.width > width ? 0 : undefined} className={`overflow-x-auto rounded-md ${FRAME_FOCUS}`}>
          <div aria-hidden="true" className="relative" style={{ width: map.width, height: map.height }}>
            <svg width={map.width} height={map.height} className="absolute inset-0 text-frame-muted">
              <defs>
                <marker id={arrow} viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
                  <path d="M0 0L8 4L0 8z" fill="currentColor" />
                </marker>
              </defs>
              {map.lines.map((l) => (
                <path key={`${l.from} ${l.to}`} d={rounded(l.path)} fill="none" stroke="currentColor" strokeWidth="2" markerEnd={`url(#${arrow})`} markerStart={l.both ? `url(#${arrow})` : undefined} />
              ))}
            </svg>
            {map.nodes.map((n) => (
              <div key={n.id} className={`absolute rounded-md overflow-clip border bg-frame-surface ${n.start ? 'border-success outline outline-1 outline-success' : 'border-control-line'}`} style={{ left: n.x, top: n.y, width: n.w, height: n.h }}>
                <PlaceStill doc={doc} looks={looks} place={n.id} ratio={ratioOf(doc)} />
                <p className="px-2.5 flex items-center" style={{ height: NAME }}>
                  <span className="line-clamp-2 text-sm leading-[19px] font-bold text-frame-strong break-keep wrap-anywhere">
                    {n.number} {n.name}
                  </span>
                </p>
              </div>
            ))}
            {map.lines.map((l) => (
              <span
                key={`${l.from} ${l.to}`}
                title={l.full}
                className="absolute grid place-items-center rounded border border-frame-line bg-frame-base text-[13px] leading-none text-frame-primary whitespace-nowrap overflow-clip"
                style={{ left: l.at.x, top: l.at.y, width: l.at.w, height: l.at.h }}
              >
                {l.words}
              </span>
            ))}
          </div>
        </div>
      </div>
      <SpokenMap doc={doc} />
    </section>
  );
}

/** The map in words: each scene, what it is about, and where it leads */
export function SpokenMap({ doc }: { doc: ScenarioDoc }) {
  const L = t().scenarios.map;
  const all = links(doc);
  const places = placesOf(doc);
  const nameOf = (id: string) => {
    const i = places.findIndex((p) => p.id === id);
    return `${i + 1} ${places[i].name ?? id}`;
  };
  return (
    <ol className="sr-only">
      {places.map((p) => (
        <li key={p.id}>
          {nameOf(p.id)}
          {p.about && ` — ${p.about}`}
          <ul>
            {all.map((l) =>
              l.from === p.id ? (
                <li key={l.to}>{L.leads(tell(l.by, lang()), nameOf(l.to))}</li>
              ) : (
                // the words are those of the way there
                l.both && l.to === p.id && <li key={l.from}>{L.back(nameOf(l.from))}</li>
              ),
            )}
          </ul>
        </li>
      ))}
    </ol>
  );
}
