// Beside a running scenario: where it stands, its values, the orders of the demo and what has happened. Pure (tests draw it).
import { useEffect, useRef } from 'react';
import { t } from '../../i18n';
import type { StatusLine } from './engine';

export interface PanelProps {
  kind: 'game' | 'app';
  now: { name: string; about?: string };
  status: readonly StatusLine[];
  /** the orders of the demo · `at` = how many are behind · null = a person plays */
  orders: readonly string[];
  at: number | null;
  /** oldest first */
  log: readonly { when: string; text: string }[];
}

/** As many of the last things that happened are shown */
const LAST = 40;
const H3 = 'text-[13px] leading-5 font-semibold text-frame-muted';

export function Panel({ kind, now, status, orders, at, log }: PanelProps) {
  const L = t().scenarios.panel;
  const current = useRef<HTMLLIElement>(null);
  // the row of orders follows the demo, by itself — the page does not move
  useEffect(() => {
    const el = current.current;
    const box = el?.parentElement;
    if (el && box) box.scrollTop = el.offsetTop - box.offsetTop - box.clientHeight / 2 + el.clientHeight / 2;
  }, [at]);
  return (
    <aside aria-label={L.title} className="min-w-0 rounded-md border border-frame-line bg-frame-surface p-4 grid gap-x-8 gap-y-5 content-start @min-[34rem]/side:grid-cols-2 @min-[56rem]/side:grid-cols-4">
      <section>
        <h3 className={H3}>{kind === 'game' ? L.scene : L.screen}</h3>
        <p aria-live="polite" className="mt-1 text-lg leading-snug font-bold text-frame-strong break-keep wrap-anywhere">
          {now.name}
        </p>
        {now.about && <p className="mt-1 text-sm leading-[22px] text-frame-secondary break-keep wrap-anywhere">{now.about}</p>}
      </section>
      {status.length > 0 && (
        <section>
          <h3 className={H3}>{L.status}</h3>
          <dl className="mt-1 divide-y divide-frame-raised text-sm">
            {status.map((s) => (
              <div key={s.key} className="flex justify-between gap-4 py-1">
                <dt className="flex-none max-w-1/2 text-frame-muted wrap-anywhere">{s.name}</dt>
                <dd className="min-w-0 text-right font-semibold text-frame-strong tabular-nums wrap-anywhere line-clamp-3">{s.value}</dd>
              </div>
            ))}
          </dl>
        </section>
      )}
      {orders.length > 0 && (
        <section>
          <h3 className={H3}>{L.orders}</h3>
          <ol aria-label={L.orders} className="mt-1.5 flex flex-wrap gap-1.5 max-h-32 overflow-y-auto">
            {orders.map((o, i) => {
              const is = at === null ? 'ahead' : i < at ? 'past' : i === at ? 'now' : 'ahead';
              return (
                <li
                  key={i}
                  ref={is === 'now' ? current : undefined}
                  aria-current={is === 'now' ? 'step' : undefined}
                  className={`max-w-full truncate rounded border px-1.5 font-mono text-xs leading-5 ${is === 'now' ? 'border-accent bg-frame-raised text-frame-strong' : 'border-frame-line text-frame-muted'} ${is === 'past' ? 'line-through' : ''}`}
                >
                  {o}
                </li>
              );
            })}
          </ol>
        </section>
      )}
      <section>
        <h3 className={H3}>{L.log}</h3>
        {log.length === 0 && <p className="mt-1 text-sm text-frame-muted">{L.nothing}</p>}
        {/* newest first, so that the last thing is seen without scrolling · read out as it comes */}
        <ol role="log" aria-label={L.log} className="mt-1 max-h-64 overflow-y-auto divide-y divide-frame-raised text-sm">
          {log
            .slice(-LAST)
            .reverse()
            .map((l, i) => (
              <li key={log.length - i} className="flex gap-3 py-1">
                <span className="flex-none w-12 text-frame-muted tabular-nums">{l.when}</span>
                <span className="min-w-0 text-frame-secondary wrap-anywhere">{l.text}</span>
              </li>
            ))}
        </ol>
      </section>
    </aside>
  );
}
