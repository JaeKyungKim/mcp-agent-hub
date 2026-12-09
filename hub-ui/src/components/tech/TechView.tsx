import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import axios from 'axios';
import Md from '../reports/Md';
import TechMd from './TechMd';
import { ringOf, meaningOf, STATUS_STEPPER } from './techScope';
import type { TechDetail } from './techScope';
import { fmtDateTime } from '../../i18n/format';
import { rich } from '../../i18n/rich';
import { t } from '../../i18n';

// 우측 상세 — techKey로 GET /api/tech/:key를 keyed fetch(취소 플래그 + viewKey 스테일 가드,
// GuideView 관례). 2컬럼: 본문(요약·rationale·tradeoffs·대체 대상·사용처·연결 코드맵) + 우측
// 사이드바(상태 링 스테퍼·ID·분류·검토일·참조). 표시 데이터는 전부 커널 assembleTechDetail 소스.
// summary·refs는 인라인 <Md>, 장문 필드(rationale·tradeoffs·usage.note)는 리치 <TechMd>
// (heading/list/table/fenced-code) — 작성 템플릿의 섹션 구조를 그대로 렌더.
export default function TechView({
  techKey,
  onBack,
  onSelectTech,
}: {
  techKey: string;
  onBack: () => void;
  onSelectTech?: (techKey: string) => void; // 대체 대상(supersedes) 클릭 시 그 노드로 이동
}) {
  const [loaded, setLoaded] = useState<{ key: string; tech: TechDetail | null; error: string | null }>({
    key: techKey,
    tech: null,
    error: null,
  });

  useEffect(() => {
    let cancelled = false;
    axios
      .get<{ data: TechDetail }>(`/api/tech/${encodeURIComponent(techKey)}`)
      .then((r) => {
        if (!cancelled) setLoaded({ key: techKey, tech: r.data.data, error: null });
      })
      .catch(() => {
        if (!cancelled) setLoaded({ key: techKey, tech: null, error: t().tech.view.loadFail });
      });
    return () => {
      cancelled = true;
    };
  }, [techKey]);

  const tech = loaded.key === techKey ? loaded.tech : null;
  const error = loaded.key === techKey ? loaded.error : null;
  const L = t().tech.view;

  if (error) return <div className="p-6 text-xs text-red-400">{error}</div>;
  if (!tech) return <div className="p-6 text-xs text-gray-500">{L.loading}</div>;

  const ring = ringOf(tech.status);
  // 브레드크럼 = 첫(알파벳순) 카테고리 경로를 위치 힌트로 표시(다중분류는 정렬만 있고 '대표' 개념이
  // 없으므로 임의 선택 — 전체 분류는 사이드바에 노출). 카테고리 없으면 'Tech Registry'만.
  const crumbs = (tech.categories[0] ?? '').split('/').filter(Boolean);
  // `?? []` 방어 — related는 최신 배포에서 추가된 필드. FE/BE 비동시 배포(새 번들 + related 미포함
  // payload) 시 undefined.length 크래시(에러 바운더리 없음 → 앱 언마운트)를 막는다(GuideView 관례).
  const related = tech.related ?? [];

  return (
    <div className="max-w-5xl mx-auto p-6 flex flex-col gap-4">
      {/* top bar: 목록 · 브레드크럼 · 조직 전역 읽기 전용 */}
      <div className="flex items-center gap-2 text-[11px] flex-wrap">
        <button onClick={onBack} className="text-gray-400 hover:text-white font-mono">
          {L.back}
        </button>
        <span className="text-gray-700">·</span>
        <span className="text-gray-500 font-mono">Tech Registry</span>
        {crumbs.map((c, i) => (
          <span key={i} className="flex items-center gap-2">
            <span className="text-gray-700">/</span>
            <span className="text-gray-400 font-mono">{c}</span>
          </span>
        ))}
        <span className="ml-auto text-gray-600 hidden sm:inline">{L.scopeNote}</span>
      </div>

      <div className="flex flex-col lg:flex-row gap-6 items-start">
        {/* ── MAIN ─────────────────────────────────────────── */}
        <div className="flex-1 min-w-0 flex flex-col gap-5 w-full">
          {/* title + summary */}
          <div className="flex flex-col gap-2">
            <div className="flex items-center gap-2 flex-wrap">
              <h1 className="text-xl font-bold text-white leading-tight">{tech.title}</h1>
              {tech.reviewOverdue && (
                <span
                  className="text-[10px] font-mono text-red-300 bg-red-900/30 border border-red-800/50 rounded px-1.5 py-0.5"
                  title={L.overdueTitle(String(tech.reviewDate))}
                >
                  {L.overdue}
                </span>
              )}
            </div>
            {tech.summary && (
              <div className="text-sm text-gray-300 leading-relaxed">
                <Md>{tech.summary}</Md>
              </div>
            )}
          </div>

          {tech.rationale && (
            <Section title={L.rationale}>
              <TechMd>{tech.rationale}</TechMd>
            </Section>
          )}

          {tech.tradeoffs && (
            <Section title={L.tradeoffs}>
              <TechMd>{tech.tradeoffs}</TechMd>
            </Section>
          )}

          {/* 대체 대상 — supersedes가 가리키는 "이 기술이 대체하려는 기존(구식) 노드". 방향 = predecessor.
              (헤더를 '현재 대안'으로 두면 대체당하는 구식 노드를 현재 추천처럼 오독하므로 '대체 대상'으로.) 클릭 시 그 노드로 이동. */}
          {tech.supersedes &&
            (() => {
              const supRing = ringOf(tech.supersedes.status);
              const clickable = !!onSelectTech;
              return (
                <Section title={L.supersedes}>
                  <button
                    onClick={() => onSelectTech?.(tech.supersedes!.techKey)}
                    disabled={!clickable}
                    className={`w-full text-left rounded-lg border border-gray-700 bg-gray-800/40 px-3 py-2.5 flex items-center gap-2 transition ${
                      clickable ? 'hover:bg-gray-700/50 hover:border-gray-600 cursor-pointer' : 'cursor-default'
                    }`}
                  >
                    <span className="text-gray-500 flex-shrink-0" aria-hidden>
                      ↹
                    </span>
                    <span className={`w-2 h-2 rounded-full flex-shrink-0 ${supRing.dot}`} />
                    <span className="text-sm text-gray-100 font-medium truncate">{tech.supersedes.title}</span>
                    <span
                      className={`text-[10px] font-mono rounded px-1.5 py-0.5 border flex-shrink-0 ${supRing.cls}`}
                    >
                      {supRing.label}
                    </span>
                    <code className="text-[11px] font-mono text-gray-500 ml-auto flex-shrink-0 hidden sm:inline">
                      {tech.supersedes.techKey}
                    </code>
                    {clickable && <span className="text-gray-500 flex-shrink-0">→</span>}
                  </button>
                  <p className="text-[10px] text-gray-600 mt-1">{L.supersedesNote}</p>
                </Section>
              );
            })()}

          {/* 관련 기술 — related(see-also). supersedes(대체 계보)와 달리 "관련" 링크. 이 노드가 건 링크만
              저장(대칭 백링크 미지원 — feature_guides related 관례). 클릭 시 이동. */}
          {related.length > 0 && (
            <Section title={L.related(related.length)}>
              <div className="flex flex-col gap-2">
                {related.map((r) => {
                  const rRing = ringOf(r.status);
                  const clickable = !!onSelectTech;
                  return (
                    <button
                      key={r.techKey}
                      onClick={() => onSelectTech?.(r.techKey)}
                      disabled={!clickable}
                      className={`w-full text-left rounded-lg border border-gray-700 bg-gray-800/40 px-3 py-2 flex items-center gap-2 transition ${
                        clickable ? 'hover:bg-gray-700/50 hover:border-gray-600 cursor-pointer' : 'cursor-default'
                      }`}
                    >
                      <span className="text-gray-500 flex-shrink-0" aria-hidden>
                        ↔
                      </span>
                      <span className={`w-2 h-2 rounded-full flex-shrink-0 ${rRing.dot}`} />
                      <span className="text-sm text-gray-100 font-medium truncate">{r.title}</span>
                      <span
                        className={`text-[10px] font-mono rounded px-1.5 py-0.5 border flex-shrink-0 ${rRing.cls}`}
                      >
                        {rRing.label}
                      </span>
                      <code className="text-[11px] font-mono text-gray-500 ml-auto flex-shrink-0 hidden sm:inline">
                        {r.techKey}
                      </code>
                      {clickable && <span className="text-gray-500 flex-shrink-0">→</span>}
                    </button>
                  );
                })}
              </div>
              <p className="text-[10px] text-gray-600 mt-1">{L.relatedNote}</p>
            </Section>
          )}

          {/* 사용처 — 누가 쓰나 (workspace/project + note) */}
          <Section title={L.usage(tech.usage.length)}>
            {tech.usage.length === 0 ? (
              <div className="text-[11px] text-gray-600 rounded-lg border border-dashed border-gray-700 px-3 py-3">
                {rich(L.noUsage, { tool: <code className="text-gray-500">set_tech_usage</code> })}
              </div>
            ) : (
              <div className="flex flex-col gap-2">
                {tech.usage.map((u) => (
                  <div
                    key={`${u.workspace}/${u.project}`}
                    className="rounded-lg border border-gray-700 bg-gray-800/40 px-3 py-2.5 flex flex-col gap-1"
                  >
                    <div className="flex items-center gap-1.5">
                      <span className="text-teal-500 flex-shrink-0" aria-hidden>
                        ▦
                      </span>
                      <code className="text-teal-300 font-mono text-xs">
                        {u.workspace} / {u.project}
                      </code>
                    </div>
                    {u.note && (
                      <div className="pl-5">
                        <TechMd>{u.note}</TechMd>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </Section>

          {/* 연결된 코드맵 — 조직 '무엇/왜' → 앱 '어디/유효한가'(feature_guide, 라이브 git freshness) */}
          {tech.guideLinks.length > 0 && (
            <Section title={L.guides(tech.guideLinks.length)}>
              <div className="flex flex-col gap-2">
                {tech.guideLinks.map((g) => (
                  <div
                    key={g.id}
                    className="rounded-lg border border-gray-700 bg-gray-800/40 px-3 py-2.5 flex items-center gap-2 text-xs"
                  >
                    <span className="flex-shrink-0" aria-hidden>
                      🗺
                    </span>
                    <code className="text-teal-300 font-mono flex-shrink-0">
                      {g.workspace ? `${g.workspace}:` : ''}
                      {g.path ?? g.id}
                    </code>
                    {g.title && <span className="text-gray-400 truncate">{g.title}</span>}
                    {g.exists ? (
                      <span className="text-gray-600 ml-auto flex-shrink-0">→</span>
                    ) : (
                      <span className="text-[10px] text-red-400 ml-auto flex-shrink-0">{L.deleted}</span>
                    )}
                  </div>
                ))}
              </div>
              <p className="text-[10px] text-gray-600 mt-1">{L.guidesNote}</p>
            </Section>
          )}

          {/* meta footer */}
          <div className="flex items-center gap-4 flex-wrap text-[11px] text-gray-500 pt-3 border-t border-gray-700 font-mono">
            <span title={L.authorTitle}>{tech.author ?? L.unknownAuthor}</span>
            <span>{tech.updatedAt ? fmtDateTime(tech.updatedAt) : '—'}</span>
          </div>
        </div>

        {/* ── SIDEBAR ──────────────────────────────────────── */}
        <aside className="w-full lg:w-72 flex-shrink-0 flex flex-col gap-4">
          {/* 상태 카드 — 큰 상태 + 의미 + 세로 링 스테퍼 */}
          <div className="rounded-lg border border-gray-700 bg-gray-800/40 p-4 flex flex-col gap-3">
            <div className="text-[10px] font-semibold text-gray-500 uppercase tracking-wide">{L.status}</div>
            <div className="flex items-baseline gap-2">
              <span className={`w-3 h-3 rounded-full flex-shrink-0 self-center ${ring.dot}`} />
              <span className="text-lg font-bold text-white uppercase tracking-wide">{ring.label}</span>
              <span className="text-xs text-gray-400 ml-auto">{meaningOf(tech.status)}</span>
            </div>
            <StatusStepper current={tech.status} />
            <p className="text-[10px] text-gray-600 leading-relaxed">
              {L.ringNote}
            </p>
          </div>

          {/* meta rows */}
          <div className="rounded-lg border border-gray-700 bg-gray-800/40 divide-y divide-gray-800 text-xs">
            <MetaRow label="ID">
              <code className="font-mono text-gray-300 break-all">{tech.techKey}</code>
            </MetaRow>
            {tech.categories.length > 0 && (
              <MetaRow label={L.categories}>
                <div className="flex flex-wrap gap-1">
                  {tech.categories.map((c) => (
                    <span
                      key={c}
                      className="text-[10px] font-mono bg-indigo-900/40 text-indigo-300 rounded px-1.5 py-0.5"
                    >
                      {c}
                    </span>
                  ))}
                </div>
              </MetaRow>
            )}
            {tech.reviewDate && (
              <MetaRow label={L.reviewDate}>
                <span className={`font-mono ${tech.reviewOverdue ? 'text-red-400' : 'text-gray-300'}`}>
                  {tech.reviewDate}
                  {tech.reviewOverdue && L.overdueMark}
                </span>
              </MetaRow>
            )}
            {tech.refs.length > 0 && (
              <MetaRow label={L.refs}>
                <ul className="flex flex-col gap-1 min-w-0">
                  {tech.refs.map((r, i) => (
                    <li key={`${r}-${i}`} className="min-w-0">
                      {/^https?:\/\//i.test(r) ? (
                        <a
                          href={r}
                          target="_blank"
                          rel="noopener noreferrer nofollow"
                          className="text-blue-400 hover:underline break-all inline-flex items-baseline gap-0.5"
                        >
                          <span className="break-all">{r.replace(/^https?:\/\//i, '')}</span>
                          <span className="flex-shrink-0" aria-hidden>
                            ↗
                          </span>
                        </a>
                      ) : (
                        <span className="text-gray-300 break-all">
                          <Md>{r}</Md>
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
              </MetaRow>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}

// 세로 상태 링 스테퍼 — Assess→Trial→Adopt→Hold 진행에서 현재 상태를 하이라이트(레일+점).
function StatusStepper({ current }: { current: string }) {
  const L = t().tech.view;
  return (
    <div className="flex flex-col pt-0.5">
      {STATUS_STEPPER.map((s, i) => {
        const r = ringOf(s);
        const active = s === current;
        const isLast = i === STATUS_STEPPER.length - 1;
        return (
          <div key={s} className="flex items-stretch gap-2">
            <div className="flex flex-col items-center flex-shrink-0">
              <span
                className={`w-2.5 h-2.5 rounded-full flex-shrink-0 mt-0.5 ${
                  active ? `${r.dot} ring-2 ring-white/20` : 'bg-gray-700'
                }`}
              />
              {!isLast && <span className="w-px flex-1 bg-gray-700 my-0.5" />}
            </div>
            <div className={`text-xs pb-2 leading-none ${active ? 'text-white font-semibold' : 'text-gray-500'}`}>
              {s}
              {active && <span className="text-[10px] text-gray-400 ml-1.5">{L.current}</span>}
            </div>
          </div>
        );
      })}
    </div>
  );
}

function MetaRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1 px-3 py-2.5 sm:flex-row sm:items-baseline sm:gap-3">
      <span className="text-[10px] font-semibold text-gray-500 uppercase tracking-wide flex-shrink-0 sm:w-12">
        {label}
      </span>
      <div className="min-w-0 flex-1">{children}</div>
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
