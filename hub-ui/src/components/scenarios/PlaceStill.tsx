// A scene or a screen as it stands at first, as a picture that fills its box — for the list, the row of scenes and the map. Only one canvas ever
// moves: the running game's.
import { memo, useEffect, useMemo, useRef } from 'react';
import { useWidth } from '../../hooks/useWidth';
import { tone } from './appStyle';
import { AppView, type Hands } from './AppView';
import { newApp, reach, see, type AppDoc, type GameDoc, type ScenarioDoc } from './engine';
import type { Looks } from './looks';
import { placeName } from './scenarioView';
import { ShadowBox } from './ShadowBox';
import { drawStill } from './drawStill';

/** `ratio` = width by height of the box · `zoom` = canvas points for one point of a drawing, 2 where the picture is shown large. Not drawn again
 *  while the scenario beside it runs. */
export const PlaceStill = memo(function PlaceStill({ doc, looks, place, ratio, zoom = 1 }: { doc: ScenarioDoc; looks: Looks | null; place: string; ratio: number; zoom?: number }) {
  return (
    <span className="block w-full overflow-hidden bg-frame-base" style={{ aspectRatio: ratio }}>
      {doc.kind === 'game' ? looks && <SceneStill doc={doc} looks={looks} scene={place} zoom={zoom} /> : <ScreenStill doc={doc} screen={place} ratio={ratio} />}
    </span>
  );
});

function SceneStill({ doc, looks, scene, zoom }: { doc: GameDoc; looks: Looks; scene: string; zoom: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (ref.current) drawStill(ref.current, doc, looks, scene, zoom);
  }, [doc, looks, scene, zoom]);
  return <canvas ref={ref} aria-hidden="true" className="block w-full h-full object-cover" />;
}

/** The screen itself, drawn as wide as on a desk or as high as on a phone, and shrunk */
const DESK = 1200;
const PHONE = { w: 390, h: 720 };
/** A screen with more parts than this is not drawn small as well — its name stands there */
const MOST_PARTS = 1500;
const NOBODY: Hands = { onTap: () => undefined, onType: () => undefined };

function ScreenStill({ doc, screen, ratio }: { doc: AppDoc; screen: string; ratio: number }) {
  const [box, width] = useWidth<HTMLSpanElement>(320);
  const st = useMemo(() => ({ ...newApp(doc), screen }), [doc, screen]);
  const view = useMemo(() => see(doc, st), [doc, st]);
  const phone = doc.device === 'phone';
  const k = phone ? width / ratio / PHONE.h : width / DESK;
  const size = phone ? PHONE : { w: DESK, h: DESK / ratio };
  const small = useMemo(() => {
    let n = 0;
    for (const part of reach(view)) if (part && ++n > MOST_PARTS) return false;
    return true;
  }, [view]);
  return (
    <span ref={box} className="block w-full h-full">
      {small ? (
        <ShadowBox
          picture
          style={{ width: size.w, height: size.h, marginLeft: phone ? (width - size.w * k) / 2 : 0, transform: `scale(${k})`, transformOrigin: '0 0', ...(phone ? { outline: `2px solid ${tone('line')}` } : {}) }}
        >
          <AppView doc={doc} st={st} view={view} narrow={phone} hands={NOBODY} />
        </ShadowBox>
      ) : (
        <span className="grid place-items-center h-full p-3 text-sm text-frame-muted">{placeName(doc, screen)}</span>
      )}
    </span>
  );
}
