// 관리 탭 — REST(기획 #2411 · 1단계 = 읽기 칸 · 11-18 · 문서 docs/claude/admin.md). 대시보드 "관리" 탭이 탭이 열려 있을 때만 읽는다.
//   GET /admin/ops      운영 카드(C) — /health 와 같은 함수 · 기동 기록 · 실행 폴더 .env 규칙(키만) · node_modules ↔ lock
//                       (설치 꾸러미면 꾸러미 규칙 — 꾸러미 .env · 자리 규칙 · 꾸러미 파일 ↔ 도장 · src/admin/ops.ts mode)
//   GET /admin/storage  저장 공간(D) — 보이기만 · ?images=scan 일 때만 그림 고아를 센다(무거움 · 결과 다시 쓰기)
//   GET /admin/history  허브 전체 실행 히스토리(E) — Flow 히스토리와 같은 서비스 · 워크스페이스 칸만 넓힘 · 본문 없음
//   GET /admin/usage    이용 통계(A · 2단계 11-21) — 하루 집계(usage_daily) · ?days=1|7|30|90 · 툴 · 에이전트 · 경로 · 주소(끝자리만) 위 열
//   GET /admin/issues   오류 · 경고(B · 2단계) — 5분 창 요약(log_issues_5m) · ?days=1|7|30 · 날마다 수준별 수 · 많은 사건 키 위 열
//   GET /admin/backups  백업 정리 미리 보기(D5 · 3단계 11-21) — 남길 것(최근 10 + 마이그레이션 앞)과 지울 후보 · 하나하나 크기 · 합(src/admin/backups.ts)
//   POST /admin/backups/prune { labels } — 지우기(접근 표 lan_socket + step_up = 사설망 소켓 + 6자리 다시) · 누르는 순간 다시 판정해 (요청 ∩ 지금 후보)만 · 로그 한 줄
// 세션 목록(F)은 새 경로가 없다 — 접속 기기와 같은 GET /devices(끊기 = 접속 기기 탭의 [끊기] · 3단계 F = 만들지 않는다).
// 위 셋은 디스크 · 시계 · env 또는 감시 표 밖 재료를 읽어 변경 토큰을 걸지 않는다(src/api/CLAUDE.md) — 본문 해시 ETag 는 공통 훅이 단다.
// 아래 둘은 DB(감시 표 하나씩 · drizzle/0047) + 날짜만 읽는다 → 싼 변경 토큰을 건다 · 시계는 날짜(허브 현지)로만 읽으므로 그 날짜를 identity 에
// (날이 바뀌면 같은 DB 로도 토큰이 바뀐다 · env 를 identity 에 넣는 /files 와 같은 판단 · 시험 test/admin-stats.test.ts ⑤).
// 등급 = 접근 표(src/auth/access.ts) 한 줄씩 · 로그인 세션 · CSRF · 6자리 다시는 관문 훅이 건다(경로마다 손으로 검사하지 않는다). DB 쓰기 0.
import type { FastifyInstance } from 'fastify';
import { sqlite } from '../../db';
import { backupsView, logPruneResult, pruneBackups, pruneLabelsOf } from '../../admin/backups';
import { isPrivateAddress } from '../../files/store';
import { clientIpOf } from '../../util/client-ip';
import { whoOf } from './files';
import { restHealthBody } from './misc';
import { opsView } from '../../admin/ops';
import { storageView } from '../../admin/storage';
import { dayRange } from '../../flow/day';
import { hubHistoryView } from '../../flow/history';
import { tr } from '../../i18n';
import { notModified } from '../change-token';
import { localDate } from '../../util/local-time';
import { ISSUE_DAYS, USAGE_DAYS, issuesView, statsDays, usageView } from '../../admin/stats-view';

export function registerAdminRoutes(app: FastifyInstance, portApi: number) {
  app.get('/admin/ops', async () => opsView({ health: restHealthBody(portApi) }));

  app.get<{ Querystring: { images?: string } }>('/admin/storage', async (req) => storageView({ sqlite, scanImages: req.query.images === 'scan' }));

  // ?date=YYYY-MM-DD — 그날(허브 현지 · 안 주면 오늘) · 앞 날 / 다음 날은 응답의 prevDate · nextDate(Flow 히스토리와 같은 길)
  app.get<{ Querystring: { date?: string } }>('/admin/history', async (req, reply) => {
    const day = dayRange(req.query.date);
    if (!day) {
      reply.status(400);
      return { error: 'invalid_date', message: tr`date 는 YYYY-MM-DD(허브 현지 날짜)입니다 — 안 주면 오늘.` };
    }
    return hubHistoryView(day);
  });

  app.get<{ Querystring: { days?: string } }>('/admin/usage', async (req, reply) => {
    const days = statsDays(req.query.days, USAGE_DAYS);
    if (days === null) {
      reply.status(400);
      return { error: 'invalid_days', message: tr`days 는 ${USAGE_DAYS.join(' · ')} 중 하나입니다 — 안 주면 7.` };
    }
    const now = new Date();
    if (notModified(req, reply, `admin/usage:${days}:${localDate(now)}`, ['usage_daily'])) return '';
    return usageView(sqlite, days, now);
  });

  app.get<{ Querystring: { days?: string } }>('/admin/issues', async (req, reply) => {
    const days = statsDays(req.query.days, ISSUE_DAYS);
    if (days === null) {
      reply.status(400);
      return { error: 'invalid_days', message: tr`days 는 ${ISSUE_DAYS.join(' · ')} 중 하나입니다 — 안 주면 7.` };
    }
    const now = new Date();
    if (notModified(req, reply, `admin/issues:${days}:${localDate(now)}`, ['log_issues_5m'])) return '';
    return issuesView(sqlite, days, now);
  });

  // 백업 정리(3단계 D5) — 미리 보기 · 지우기가 같은 판정(src/admin/backups.ts backupPlan). 디스크를 읽어 변경 토큰 없음.
  app.get('/admin/backups', async () => backupsView());

  // 지우기 — 사설망 소켓만(파일 지우기 DELETE /files/:id 와 같은 문 · 11-21 소유자 "lan 검사 더하고" · 주소 = clientIpOf — X-Forwarded-For 는
  // HUB_TRUSTED_PROXIES 의 앞단이 넣은 것만) · 접근 표 step_up(6자리 다시 5분) · CSRF 는 관문 훅 · 요청 ∩ 지금 다시 판정한 후보만
  // (미리 보기 뒤 생긴 새 백업은 남길 것을 밀어내도 지우지 않는다)
  app.post<{ Body: { labels?: unknown } }>('/admin/backups/prune', async (req, reply) => {
    if (!isPrivateAddress(clientIpOf(req))) {
      reply.status(403);
      return { error: 'lan_only', message: tr`백업 정리는 사설망(LAN) 주소에서만 받습니다(파일 지우기와 같은 문).` };
    }
    const labels = pruneLabelsOf(req.body);
    if (!labels) {
      reply.status(400);
      return { error: 'labels_required', message: tr`labels 는 미리 보기(GET /admin/backups)의 targets 꼬리 목록입니다.` };
    }
    const r = pruneBackups(labels);
    logPruneResult(r, whoOf(req));
    return r;
  });
}
