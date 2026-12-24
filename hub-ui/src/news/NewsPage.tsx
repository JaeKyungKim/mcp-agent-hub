// News tab — what each release brought, the hub's milestones and what happened elsewhere (entries.ts), in the language of the
// dashboard. Everything is part of the dashboard build: no request to the hub, none to the outside. A person opens GitHub from
// here to look for a new version; the hub never does that by itself.
//
// Addresses: `#/news` = the list · `#/news/<id>` = one item. The list starts with what this browser has not seen since its last
// visit (newsView.ts), or else with the newest item that has a picture.
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { version as VERSION } from '../../../package.json';
import { t } from '../i18n';
import { lang } from '../i18n/state';
import { fmtMonth } from '../i18n/format';
import { FRAME_FOCUS } from '../frame/frameStyle';
import { useHubStore } from '../store/useHubStore';
import { btnLine, choice, tag } from '../components/kanban/kanbanStyle';
import { Glyph } from '../components/kanban/kanbanIcons';
import { PUBLIC_SINCE, REPO_URL, type InBoth, type NewsEntry, type Shot } from './entries';
import {
  NEWS_PICKS,
  cropStyle,
  hashForNews,
  isRelease,
  loadSeen,
  neighbours,
  newsFromHash,
  newsListing,
  pickCount,
  type NewsPick,
} from './newsView';

/** The text of an entry in the language of the dashboard */
const say = <T,>(both: InBoth<T>): T => both[lang()];
/** Vite puts every file of images/ into the build and gives its address there */
const shotUrl = (shot: Shot) => new URL(`./images/${say(shot.file)}`, import.meta.url).href;
const rowId = (e: NewsEntry) => `news-${e.id}`;
const H3 = 'text-base leading-[22px] font-semibold text-frame-strong';

export default function NewsPage() {
  const [entry, setEntry] = useState(() => newsFromHash(window.location.hash));
  useEffect(() => {
    const onHash = () => setEntry(newsFromHash(window.location.hash));
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  // what was seen before this visit — read once, then the visit counts as seen (the dot in the menu goes)
  const [seen] = useState(() => loadSeen());
  const markSeen = useHubStore((s) => s.markNewsSeen);
  useEffect(() => markSeen(), [markSeen]);
  const [pick, setPick] = useState<NewsPick>('all');

  // An item opens at its top with the focus on its title; the list comes back where it was, on the item that was open
  const scroller = useRef<HTMLDivElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const listTop = useRef(0);
  const shown = useRef<NewsEntry | null | undefined>(undefined);
  useLayoutEffect(() => {
    const before = shown.current;
    shown.current = entry;
    if (before === undefined || before === entry || !scroller.current) return;
    scroller.current.scrollTop = entry ? 0 : listTop.current;
    if (entry) heading.current?.focus({ preventScroll: true });
    else if (before) document.getElementById(rowId(before))?.focus({ preventScroll: true });
  }, [entry]);

  return (
    <div
      ref={scroller}
      onScroll={(e) => {
        if (!entry) listTop.current = e.currentTarget.scrollTop;
      }}
      className="flex-1 min-h-0 overflow-y-auto bg-frame-surface text-frame-primary text-[15px] leading-6 break-keep wrap-break-word"
    >
      <div className="max-w-[1120px] mx-auto px-4 md:px-8 pt-7 pb-14">
        {entry ? <NewsArticle key={entry.id} entry={entry} heading={heading} /> : <NewsList pick={pick} onPick={setPick} seen={seen} />}
      </div>
    </div>
  );
}

/** "New version 0.4.0" · "Milestone" and the day */
function KindAndDate({ entry }: { entry: NewsEntry }) {
  return (
    <p className="flex flex-wrap items-center gap-2 text-[13px] leading-5 text-frame-muted">
      <KindTag entry={entry} />
      <time dateTime={entry.date} className="tabular-nums">{entry.date}</time>
    </p>
  );
}

function KindTag({ entry }: { entry: NewsEntry }) {
  return (
    <span className={tag}>
      {t().news.kind[entry.kind]}
      {isRelease(entry) && ` ${entry.version}`}
    </span>
  );
}

function OutLink({ href, title, children, className = '' }: { href: string; title?: string; children: ReactNode; className?: string }) {
  return (
    <a href={href} title={title} target="_blank" rel="noopener noreferrer" className={`${btnLine} ${className}`}>
      {children}
      <Glyph name="out" />
    </a>
  );
}

function Fact({ name, children }: { name: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-[13px] leading-[18px] text-frame-muted">{name}</dt>
      <dd>{children}</dd>
    </div>
  );
}

export function NewsList({ pick, onPick, seen }: { pick: NewsPick; onPick: (p: NewsPick) => void; seen: ReadonlySet<string> | null }) {
  const L = t().news;
  const { lead, groups } = newsListing(pick, seen);
  const groupName = (key: string) => (key === 'fresh' ? L.fresh : key === 'before' ? L.before : fmtMonth(key));
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-4">
        <div className="flex flex-col gap-1">
          <h2 className="text-[28px] leading-9 font-bold text-frame-strong">{t().nav.label.news}</h2>
          <p className="text-frame-secondary">{L.upTo(VERSION)}</p>
        </div>
        <dl className="flex flex-wrap gap-x-8 gap-y-3 [&_dd]:text-lg [&_dd]:leading-[26px] [&_dd]:font-semibold [&_dd]:text-frame-strong [&_dd]:tabular-nums">
          <Fact name={L.inUse}>{VERSION}</Fact>
          <Fact name={L.publicSince}>{PUBLIC_SINCE}</Fact>
          <Fact name={L.releases}>{L.releaseCount(pickCount('release'))}</Fact>
        </dl>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div role="group" aria-label={L.picks} className="flex flex-wrap gap-2">
          {NEWS_PICKS.map((p) => (
            <button key={p} type="button" aria-pressed={p === pick} onClick={() => onPick(p)} className={choice(p === pick, false)}>
              {L.pick[p]} <span className="font-normal text-frame-muted tabular-nums">{pickCount(p)}</span>
            </button>
          ))}
        </div>
        <OutLink href={`${REPO_URL}/releases`} title={L.checkNewTitle}>
          {L.checkNew}
        </OutLink>
      </div>
      {lead?.shots && (
        <article className="flex flex-wrap rounded-md overflow-hidden border border-frame-line bg-frame-base">
          <img src={shotUrl(lead.shots[0])} alt={say(lead.shots[0].caption)} className="flex-[3_1_420px] min-w-0 aspect-[5/3] object-cover object-left-top bg-frame-raised" />
          <div className="flex-[2_1_320px] min-w-0 p-6 flex flex-col items-start justify-center gap-3">
            <KindAndDate entry={lead} />
            <h3 className="text-[26px] leading-[34px] font-bold text-frame-strong text-balance">{say(lead.title)}</h3>
            <p className="text-frame-secondary text-pretty">{say(lead.lead)}</p>
            <a id={rowId(lead)} href={hashForNews(lead.id)} className={btnLine}>
              {L.read}
              <span className="sr-only">: {say(lead.title)}</span>
            </a>
          </div>
        </article>
      )}
      {groups.map((g) => (
        <section key={g.key}>
          <h3 className="py-2 text-[15px] leading-[22px] font-semibold text-frame-strong border-b border-frame-line">
            {groupName(g.key)}
            {(g.key === 'fresh' || g.key === 'before') && <span className="ml-1.5 font-normal text-frame-muted">{g.entries.length}</span>}
          </h3>
          <ul>
            {g.entries.map((e) => (
              <li key={e.id} className="border-b border-frame-raised">
                <NewsRow entry={e} />
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

function NewsRow({ entry }: { entry: NewsEntry }) {
  const shot = entry.shots?.[0];
  return (
    <a id={rowId(entry)} href={hashForNews(entry.id)} className={`group flex flex-wrap items-start gap-x-6 gap-y-2 px-2 py-4 rounded hover:bg-frame-raised ${FRAME_FOCUS}`}>
      <time dateTime={entry.date} className="flex-[0_0_96px] text-frame-muted tabular-nums">{entry.date}</time>
      <span className="flex-[1_1_240px] min-w-0 flex flex-col gap-1">
        <span className="flex flex-wrap items-center gap-2">
          <span className="text-[17px] leading-6 font-semibold text-frame-strong">{say(entry.title)}</span>
          <KindTag entry={entry} />
        </span>
        <span className="text-frame-secondary text-pretty">{say(entry.lead)}</span>
      </span>
      {shot && (
        <span className="relative flex-[0_0_216px] h-26 rounded overflow-hidden border border-frame-line bg-frame-base">
          <img src={shotUrl(shot)} alt="" loading="lazy" style={cropStyle(shot)} className="absolute max-w-none" />
        </span>
      )}
    </a>
  );
}

export function NewsArticle({ entry, heading }: { entry: NewsEntry; heading?: React.Ref<HTMLHeadingElement> }) {
  const L = t().news;
  const { newer, older } = neighbours(entry);
  const lists: [string, readonly string[] | undefined][] = isRelease(entry)
    ? [[L.added, entry.added && say(entry.added)], [L.changed, entry.changed && say(entry.changed)], [L.fixed, entry.fixed && say(entry.fixed)]]
    : [[entry.points ? say(entry.points.title) : '', entry.points && say(entry.points.items)]];
  return (
    <div className="flex flex-col gap-5">
      <a href={hashForNews()} className={`self-start -ml-2.5 px-2.5 min-h-11 inline-flex items-center gap-1.5 rounded text-frame-secondary hover:bg-frame-raised hover:text-frame-strong ${FRAME_FOCUS}`}>
        <Glyph name="back" />
        {L.back}
      </a>
      <header className="max-w-[800px] flex flex-col gap-2.5">
        <KindAndDate entry={entry} />
        <h2 ref={heading} tabIndex={-1} className="text-[30px] leading-10 font-bold text-frame-strong text-balance outline-none">{say(entry.title)}</h2>
        <p className="text-[17px] leading-7 text-frame-secondary text-pretty">{say(entry.lead)}</p>
      </header>
      <div className="flex flex-wrap items-start gap-8">
        <div className="flex-[999_1_560px] min-w-0 flex flex-col gap-7">
          {entry.shots && <Shots shots={entry.shots} />}
          {lists.map(
            ([title, items]) =>
              items && (
                <section key={title} className="flex flex-col gap-2.5">
                  <h3 className={H3}>{title}</h3>
                  <ul className="list-disc pl-5 flex flex-col gap-2">
                    {items.map((x) => (
                      <li key={x} className="text-pretty">{x}</li>
                    ))}
                  </ul>
                </section>
              ),
          )}
        </div>
        <aside aria-label={L.about} className="flex-[1_1_280px] min-w-0 p-5 flex flex-col gap-4 rounded-md border border-frame-line bg-frame-base">
          <dl className="flex flex-col gap-3">
            {isRelease(entry) ? (
              <>
                <Fact name={L.version}>{entry.version}</Fact>
                <Fact name={L.released}>{entry.date}</Fact>
                <Fact name={L.todo}>{entry.todo ? say(entry.todo) : L.noTodo}</Fact>
                <Fact name={L.database}>{entry.database ? say(entry.database) : L.noDatabase}</Fact>
              </>
            ) : (
              <>
                <Fact name={L.date}>{entry.date}</Fact>
                {entry.status && <Fact name={L.status}>{say(entry.status)}</Fact>}
                {entry.note && <Fact name={L.note}>{say(entry.note)}</Fact>}
              </>
            )}
          </dl>
          {isRelease(entry) ? (
            <OutLink href={`${REPO_URL}/blob/main/CHANGELOG.md`}>{L.link.changelog}</OutLink>
          ) : (
            entry.link && <OutLink href={entry.link.href}>{L.link[entry.link.label]}</OutLink>
          )}
          {entry.kind === 'outside' && <p className="text-[13px] leading-5 text-frame-muted">{L.notAnthropic}</p>}
        </aside>
      </div>
      <nav aria-label={t().nav.label.news} className="flex flex-wrap justify-between gap-3 pt-4 border-t border-frame-line">
        {older && <Neighbour entry={older} name={L.older} className="-ml-2.5" />}
        {newer && <Neighbour entry={newer} name={L.newer} className="-mr-2.5 ml-auto text-right" />}
      </nav>
    </div>
  );
}

function Neighbour({ entry, name, className }: { entry: NewsEntry; name: string; className: string }) {
  return (
    <a href={hashForNews(entry.id)} className={`px-2.5 py-2 rounded hover:bg-frame-raised ${FRAME_FOCUS} ${className}`}>
      <span className="block text-[13px] leading-[18px] text-frame-muted">{name}</span>
      {say(entry.title)}
    </a>
  );
}

function Shots({ shots }: { shots: readonly Shot[] }) {
  const L = t().news;
  const [at, setAt] = useState(0);
  const url = shotUrl(shots[at]);
  return (
    <figure className="flex flex-col gap-2.5">
      <a href={url} target="_blank" rel="noopener noreferrer" title={L.enlarge} className={`block aspect-[5/3] rounded-md overflow-hidden border border-frame-line bg-frame-base ${FRAME_FOCUS}`}>
        <img src={url} alt={say(shots[at].caption)} className="w-full h-full object-contain" />
      </a>
      <figcaption className="text-sm text-frame-muted">{say(shots[at].caption)}</figcaption>
      {shots.length > 1 && (
        <div role="group" aria-label={L.shots} className="flex flex-wrap gap-2">
          {shots.map((s, i) => (
            <button
              key={say(s.file)}
              type="button"
              aria-pressed={i === at}
              aria-label={say(s.caption)}
              onClick={() => setAt(i)}
              className={`w-33 h-20 rounded overflow-hidden bg-frame-base border-2 ${i === at ? 'border-accent' : 'border-frame-line hover:border-frame-muted'} ${FRAME_FOCUS}`}
            >
              <img src={shotUrl(s)} alt="" className="w-full h-full object-cover object-left-top" />
            </button>
          ))}
        </div>
      )}
    </figure>
  );
}
