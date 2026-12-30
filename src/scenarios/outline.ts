// The screens of an app in words — for agents, who cannot open the page. The hub makes no picture of an app: page elements are laid out by a
// browser. What there is to read and to press it knows as well as the page does, because both take it from the engine's `see`.
//
// A screen is described the way the demo first comes to it, and once more for every window that opens in front of it. One the demo does not
// come to is described with the values the app starts with.
import { tr } from '../i18n';
import { headText } from '../tools/response-budget';
import { firstMoment, frontOf, isPicture, newApp, rehearsal, see, type AppDoc, type AppState, type Seen } from './engine';
import type { Sizes } from './pictures';

export interface Block {
  screen: string;
  /** which of the screen's windows is in front, counted from 1 */
  window?: number;
  /** how many orders of the demo had been carried out — null = the demo does not come here */
  after: number | null;
  text: string;
}

/** Copies of a repeated part that are written out, and letters of one text */
const COPIES = 3;
const LETTERS = 80;
const short = (s: string): string => headText(s.replace(/\s+/g, ' ').trim(), LETTERS) ?? '';

/** How to read a description — the first line of every answer that has one */
export const howToRead = (): string => tr`[글 → id] 누를 수 있다 · <안내 글 = 적힌 글 → id> 적을 수 있다 · ~ 지금은 흐려서 쓸 수 없다 · * 고른 것으로 보인다 · (글) 꼬리표나 그림 · @ 가로,세로 그림 위의 그 자리(0 ~ 100) · | 오른쪽 옆 칸`;

/** The moment that is described, and how large the pictures are that it shows */
interface Now {
  st: AppState;
  sizes: Sizes;
}

/** What is on the screen now: a line for everything that stands below something else, " · " between what stands side by side */
export function outline(doc: AppDoc, st: AppState, sizes: Sizes = {}): string {
  const v = see(doc, st);
  const now: Now = { st, sizes };
  const lines = v.over ? said(v.over, now) : [...said(v.body, now), ...said(v.foot, now)];
  if (v.toast) lines.push(tr`(알림: ${short(v.toast)})`);
  return lines.join('\n');
}

function said(s: Seen | null, now: Now): string[] {
  if (!s) return [];
  const lines = itself(s, now);
  return s.at ? [`@ ${s.at.join(',')} ${lines.join(' / ')}`] : lines;
}

function itself(s: Seen, now: Now): string[] {
  const p = s.part;
  const words = short(s.text ?? '');
  const signs = `${s.picked ? '*' : ''}${s.dim ? '~' : ''}`;
  if (p.input !== undefined) return [`${signs}<${words}${s.value ? ` = ${short(s.value)}` : ''} → ${s.id}>`];
  const lines = p.row ? beside(kidsOf(s, now)) : p.col ? kidsOf(s, now).flat() : plain(s, words, now);
  const whole = p.tap && s.id ? [`${signs}[${lines.join(' / ') || tr`(빈 자리)`} → ${s.id}]`] : lines;
  // what is pinned on a picture is pressed by itself: it stands below it
  return p.image === undefined ? whole : [...whole, ...kidsOf(s, now).flat()];
}

function plain({ part: p, text }: Seen, words: string, { st, sizes }: Now): string[] {
  if (p.meter) return [`(${p.meter.map(([name]) => `${name} ${String(st.data[name])}`).join(' · ')})`];
  if (p.icon) return [`(${p.icon})`];
  if (p.image !== undefined) {
    const alt = short(p.alt ?? '');
    if (text === undefined || !isPicture(text)) return [`(${alt || words})`];
    const size = Object.hasOwn(sizes, text) ? ` ${sizes[text].join('×')}` : '';
    return [`(${text}${size}${alt && ` — ${alt}`})`];
  }
  if (p.tag !== undefined) return [`(${words})`];
  return words ? [words] : [];
}

/** The parts inside, each with its lines. A part repeated for a list is written out a few times and then counted. */
function kidsOf(s: Seen, now: Now): string[][] {
  const out: string[][] = [];
  let nth = 0;
  for (const [i, k] of s.kids.entries()) {
    nth = k.row && s.kids[i - 1]?.part === k.part ? nth + 1 : 1;
    if (nth <= COPIES) out.push(said(k, now));
    else if (s.kids[i + 1]?.part !== k.part) out.push([tr`(같은 것 ${nth - COPIES}개 더)`]);
  }
  return out.filter((lines) => lines.length);
}

/** Side by side: on one line while each is short, otherwise one after the other */
const beside = (all: string[][]): string[] =>
  all.every((lines) => lines.length <= 2) ? (all.length ? [all.map((lines) => lines.join(' / ')).join(' · ')] : []) : all.flatMap((lines, i) => (i ? ['|', ...lines] : lines));

/** Every screen of the app and every window the demo opens. Each call plays one order of the demo or describes one screen; the last one answers. */
export function outlines(doc: AppDoc, sizes: Sizes = {}): () => Block[] | null {
  const st = firstMoment(doc) as AppState;
  const play = rehearsal(doc, undefined, st);
  const found: Block[] = [];
  const note = (now: AppState, after: number | null) => {
    const front = frontOf(doc, now);
    const window = front ? 1 + (doc.screens.find((s) => s.id === now.screen)?.over?.indexOf(front) ?? 0) : undefined;
    if (!found.some((b) => b.screen === now.screen && b.window === window)) found.push({ screen: now.screen, ...(window && { window }), after, text: outline(doc, now, sizes) });
  };
  // with everything found the rest of the demo has nothing to add
  const all = doc.screens.reduce((n, s) => n + 1 + (s.over?.length ?? 0), 0);
  let after = -1;
  let rest: string[] | null = null;
  return () => {
    if (found.length === all) return found;
    if (rest === null) {
      const over = after >= 0 && play(1) !== null;
      after += 1;
      if (!over) note(st, after);
      else rest = doc.screens.map((s) => s.id).filter((id) => !found.some((b) => b.screen === id));
      return null;
    }
    const next = rest.shift();
    if (next === undefined) return found;
    note({ ...newApp(doc), screen: next }, null);
    return null;
  };
}

/** "# shop (주문) · 앞에 뜬 창 1 · 시연 3번째 줄 뒤" */
export function titleOf(doc: AppDoc, b: Pick<Block, 'screen' | 'window' | 'after'>): string {
  const name = doc.screens.find((s) => s.id === b.screen)?.name;
  const when = b.after === null ? tr`시연이 지나지 않음 — 처음 값` : b.after === 0 ? tr`처음` : tr`시연 ${b.after}번째 줄 뒤`;
  return `# ${b.screen}${name ? ` (${name})` : ''}${b.window ? ` · ${tr`앞에 뜬 창 ${b.window}`}` : ''} · ${when}`;
}
