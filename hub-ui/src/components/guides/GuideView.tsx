import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import axios from 'axios';
import Md from '../reports/Md';
import FreshnessBadge from './FreshnessBadge';
import type { GuideMeta } from './GuideTree';
import { fmtDateTime } from '../../i18n/format';
import { t } from '../../i18n';

interface KeyFile {
  path: string;
  role?: string;
}
interface Freshness {
  state: string;
  anchor?: string;
  head?: string;
  changed?: string[];
  missing?: string[]; // 'moved' state — watched key_files absent at the current tip
}
// (c) 위키모델 링크 — 서버가 저장된 node id를 현재 경로로 렌더(대상 이동에도 생존).
interface RelatedLink {
  featureKey: string | null;
  title: string | null;
  summary: string | null;
  kind: string | null;
}
interface GuideDetail {
  workspaceId: string;
  featureKey: string;
  project: string | null;
  summary: string;
  entryPoints: string[];
  keyFiles: KeyFile[];
  extendHere: string | null;
  gotchas: string[];
  gates: string | null;
  anchorCommit: string;
  authorAgentId: string | null;
  verified: boolean;
  verifiedBy?: string | null;
  verifiedAt?: string | null; // 검증 시점 커밋 (null=미검증)
  verification?: Freshness | null; // verified_at 대비 freshness — "검증 이후 얼마나 움직였나"
  verificationNote?: string | null;
  updatedAt: string | null;
  related?: RelatedLink[];
  freshness: Freshness;
  freshnessNote: string;
  commitsSinceAnchor: number | null;
}

const NOTE_CLS: Record<string, string> = {
  fresh: 'bg-green-900/30 border-green-700/50 text-green-200',
  drift: 'bg-yellow-900/30 border-yellow-700/50 text-yellow-200',
  moved: 'bg-orange-900/30 border-orange-700/50 text-orange-200',
  diverged: 'bg-red-900/30 border-red-700/50 text-red-200',
  bad_anchor: 'bg-red-900/30 border-red-700/50 text-red-200',
  no_repo: 'bg-red-900/20 border-red-800/50 text-red-200',
  unknown: 'bg-gray-800 border-gray-500 text-gray-200', // 판정 불가(#2211 M4) — 문구는 서버(freshnessNote · verificationNote)
};
const DOT_CLS: Record<string, string> = {
  fresh: 'bg-green-400',
  drift: 'bg-yellow-400',
  moved: 'bg-orange-400',
  diverged: 'bg-red-400',
  bad_anchor: 'bg-red-400',
  no_repo: 'bg-red-400',
  unknown: 'bg-gray-400',
};

export default function GuideView({
  workspaceId,
  featureKey,
  childGuides = [],
  onSelect,
  refreshKey,
}: {
  workspaceId: string;
  featureKey: string;
  childGuides?: GuideMeta[];
  onSelect?: (key: string) => void;
  refreshKey?: number; // bump to re-fetch the open detail (e.g. after a repo branch/sync change)
}) {
  const viewKey = `${workspaceId}::${featureKey}`;
  const [loaded, setLoaded] = useState<{ key: string; guide: GuideDetail | null; error: string | null }>({
    key: viewKey,
    guide: null,
    error: null,
  });

  useEffect(() => {
    let cancelled = false;
    const key = `${workspaceId}::${featureKey}`;
    // encode per-segment so nested paths ("report/blocks") stay path-shaped for the
    // wildcard detail route (only weird chars in a segment get percent-encoded).
    const encoded = featureKey.split('/').map(encodeURIComponent).join('/');
    axios
      .get<GuideDetail>(`/api/workspaces/${encodeURIComponent(workspaceId)}/feature-guides/${encoded}`)
      .then((r) => {
        if (!cancelled) setLoaded({ key, guide: r.data, error: null });
      })
      .catch(() => {
        if (!cancelled) setLoaded({ key, guide: null, error: t().guides.view.loadFail });
      });
    return () => {
      cancelled = true;
    };
    // refreshKey is a re-fetch trigger (repo branch/sync change) — re-runs with the same key, so the
    // stale-key guard still matches and the freshness/note update in place (no loading flash).
  }, [workspaceId, featureKey, refreshKey]);

  const guide = loaded.key === viewKey ? loaded.guide : null;
  const error = loaded.key === viewKey ? loaded.error : null;
  const L = t().guides.view;

  if (error) return <div className="p-6 text-xs text-red-400">{error}</div>;
  if (!guide) return <div className="p-6 text-xs text-gray-500">{L.loading}</div>;

  const noteCls = NOTE_CLS[guide.freshness.state] ?? 'bg-gray-800 border-gray-700 text-gray-200';
  const behind = guide.commitsSinceAnchor;
  const relLinks = (guide.related ?? []).filter(
    (r): r is RelatedLink & { featureKey: string } => !!r.featureKey,
  );
  // 'moved' freshness marks which watched paths are gone at the tip — flag them right on the row.
  const missingKeyFiles = new Set(guide.freshness.missing ?? []);
  // verified badge color = verification freshness: fresh → teal(신뢰), else orange(검증 이후 변경 → 재검증).
  const verifState = guide.verification?.state;
  const verifBadgeCls =
    verifState && verifState !== 'fresh'
      ? 'bg-orange-900/30 text-orange-300 border border-orange-700/50'
      : 'bg-teal-900/40 text-teal-300 border border-teal-700/50';

  return (
    <div className="max-w-4xl mx-auto p-6 flex flex-col gap-5">
      {/* header */}
      <div className="flex flex-col gap-2">
        <div className="flex items-center gap-2 flex-wrap">
          <h1 className="text-lg font-bold text-white font-mono">{guide.featureKey}</h1>
          <FreshnessBadge
            state={guide.freshness.state}
            changedCount={guide.freshness.changed?.length}
            missingCount={guide.freshness.missing?.length}
          />
          {behind != null && behind > 0 && (
            <span
              className="text-[10px] font-mono bg-gray-800 text-gray-300 rounded px-1.5 py-0.5 border border-gray-700"
              title={L.behindTitle}
            >
              {L.behind(behind)}
            </span>
          )}
          {guide.project && (
            <span className="text-[11px] font-mono bg-indigo-900/40 text-indigo-300 rounded px-1.5 py-0.5">
              {guide.project}
            </span>
          )}
          {guide.verifiedAt ? (
            <span
              className={`text-[11px] font-mono rounded px-1.5 py-0.5 ${verifBadgeCls}`}
              title={L.verifiedTitle(guide.verifiedBy ?? '?', guide.verifiedAt)}
            >
              ✓ {guide.verifiedBy ?? '?'} @ {guide.verifiedAt.slice(0, 10)}
            </span>
          ) : guide.verified ? (
            <span className="text-[11px] font-mono bg-teal-900/40 text-teal-300 rounded px-1.5 py-0.5">✓ verified</span>
          ) : null}
        </div>
        <div className="text-sm text-gray-300">
          <Md>{guide.summary}</Md>
        </div>
      </div>

      {/* freshness note — the "맹신 금지" contract surfaces here, color-coded by state */}
      <div className={`text-xs rounded-lg border px-3 py-2 leading-relaxed ${noteCls}`}>
        {guide.freshnessNote}
        {guide.freshness.state === 'drift' && guide.freshness.changed && guide.freshness.changed.length > 0 && (
          <ul className="mt-1.5 flex flex-col gap-0.5">
            {guide.freshness.changed.map((f) => (
              <li key={f} className="font-mono text-[11px] text-yellow-300">
                • {f}
              </li>
            ))}
          </ul>
        )}
        {guide.freshness.state === 'moved' && (
          <ul className="mt-1.5 flex flex-col gap-0.5">
            {(guide.freshness.missing ?? []).map((f) => (
              <li key={f} className="font-mono text-[11px] text-orange-300">
                ✗ {f} <span className="text-orange-400/70">{L.notAtTip}</span>
              </li>
            ))}
            {(guide.freshness.changed ?? []).map((f) => (
              <li key={f} className="font-mono text-[11px] text-yellow-300">
                • {f} <span className="text-yellow-400/70">{L.changedMark}</span>
              </li>
            ))}
          </ul>
        )}
      </div>

      {/* verification — maintainer 확인이 커밋(verified_at)에 고정되고 freshness로 판정됨 (E 강화안) */}
      {guide.verifiedAt && guide.verification && (
        <div className={`text-xs rounded-lg border px-3 py-2 leading-relaxed ${NOTE_CLS[guide.verification.state] ?? 'bg-gray-800 border-gray-700 text-gray-200'}`}>
          <span className="font-mono text-[10px] uppercase tracking-wide opacity-70">{L.verifyFreshness}</span>
          <div className="mt-1">{guide.verificationNote}</div>
        </div>
      )}

      {/* overview: auto-rendered direct children (routing to leaf guides) */}
      {childGuides.length > 0 && (
        <Section title={L.children(childGuides.length)}>
          <div className="rounded-lg border border-gray-700 overflow-hidden">
            {childGuides.map((c) => (
              <button
                key={c.featureKey}
                onClick={() => onSelect?.(c.featureKey)}
                className="w-full text-left flex items-center gap-2 px-3 py-2 text-xs hover:bg-gray-800/60 border-b border-gray-800 last:border-b-0"
              >
                <span className={`w-2 h-2 rounded-full flex-shrink-0 ${DOT_CLS[c.freshness] ?? 'bg-gray-500'}`} />
                <code className="text-teal-300 font-mono flex-shrink-0">{c.featureKey.split('/').pop()}</code>
                <span className="text-gray-400 truncate">{c.summary}</span>
              </button>
            ))}
          </div>
        </Section>
      )}

      {/* related: id-based wiki links, rendered by current path (survive target moves) */}
      {relLinks.length > 0 && (
        <Section title={L.related(relLinks.length)}>
          <div className="rounded-lg border border-gray-700 overflow-hidden">
            {relLinks.map((r) => (
              <button
                key={r.featureKey}
                onClick={() => onSelect?.(r.featureKey)}
                className="w-full text-left flex items-center gap-2 px-3 py-2 text-xs hover:bg-gray-800/60 border-b border-gray-800 last:border-b-0"
              >
                <span className="text-gray-500 flex-shrink-0">🔗</span>
                <code className="text-teal-300 font-mono flex-shrink-0">{r.title || r.featureKey}</code>
                {r.summary && <span className="text-gray-400 truncate">{r.summary}</span>}
              </button>
            ))}
          </div>
        </Section>
      )}

      <Section title="Key files">
        <div className="rounded-lg border border-gray-700 overflow-hidden">
          {guide.keyFiles.map((k, i) => (
            <div
              key={k.path}
              className={`flex flex-col sm:flex-row sm:items-baseline gap-1 sm:gap-3 px-3 py-2 text-xs ${
                i > 0 ? 'border-t border-gray-800' : ''
              }`}
            >
              <code
                className={`font-mono flex-shrink-0 ${missingKeyFiles.has(k.path) ? 'text-orange-300 line-through decoration-orange-500/60' : 'text-teal-300'}`}
              >
                {k.path}
              </code>
              {missingKeyFiles.has(k.path) && (
                <span className="text-[10px] font-mono text-orange-300 bg-orange-900/40 border border-orange-700/50 rounded px-1 flex-shrink-0">
                  {L.notAtTipBadge}
                </span>
              )}
              {k.role && (
                <span className="text-gray-400">
                  <Md>{k.role}</Md>
                </span>
              )}
            </div>
          ))}
        </div>
      </Section>

      {guide.entryPoints.length > 0 && (
        <Section title="Entry points">
          <ul className="flex flex-col gap-1">
            {guide.entryPoints.map((e) => (
              <li key={e} className="text-xs font-mono text-gray-300">
                ↳ {e}
              </li>
            ))}
          </ul>
        </Section>
      )}

      {guide.extendHere && (
        <Section title="Extend here">
          <div className="text-xs text-gray-300 leading-relaxed">
            <Md>{guide.extendHere}</Md>
          </div>
        </Section>
      )}

      {guide.gotchas.length > 0 && (
        <Section title="Gotchas">
          <ul className="flex flex-col gap-1.5">
            {guide.gotchas.map((g, i) => (
              <li key={i} className="text-xs text-amber-200/90 flex gap-2">
                <span className="text-amber-500 flex-shrink-0">⚠</span>
                <span>
                  <Md>{g}</Md>
                </span>
              </li>
            ))}
          </ul>
        </Section>
      )}

      {guide.gates && (
        <Section title="Gates">
          <div className="text-xs text-gray-300">
            <Md>{guide.gates}</Md>
          </div>
        </Section>
      )}

      {/* meta footer */}
      <div className="flex items-center gap-4 flex-wrap text-[11px] text-gray-500 pt-3 border-t border-gray-700 font-mono">
        {guide.anchorCommit && (
          <span title={L.anchorTitle}>
            anchor {guide.anchorCommit.slice(0, 10)}
            {guide.freshness.head ? ` · HEAD ${guide.freshness.head}` : ''}
          </span>
        )}
        <span>{guide.authorAgentId ?? L.unknownAuthor}</span>
        <span>{guide.updatedAt ? fmtDateTime(guide.updatedAt) : '—'}</span>
      </div>
    </div>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-2">
      <h2 className="text-xs font-semibold text-gray-400 uppercase tracking-wide">{title}</h2>
      {children}
    </div>
  );
}
