// 관리 탭 3단계 — 백업 정리 자료(11-21 · 기획 3판 #2721 09 절 D5 · 서버 = src/admin/backups.ts · 문서 docs/claude/admin.md "3단계").
// ⭐ 관리 탭에서 바꾸는 요청은 이 파일의 POST 하나뿐이다(hub-ui/test/admin-view.test.ts 가 AdminPage · adminData 엔 0 · 여기엔 이것 하나임을 본다).
//   · 미리 보기 = 단추를 누를 때 한 번(GET /admin/backups — 디스크를 읽는다 · 주기에 싣지 않는다)
//   · 지우기 = 미리 보기의 지울 후보 꼬리 그대로(pruneBody) → 서버가 다시 판정해 (요청 ∩ 지금 후보)만 지운다
//   · 6자리 다시(step_up) · CSRF 는 axios 처리(src/auth/authClient.ts)가 맡는다 — 403 step_up_required 면 대화창을 띄우고 한 번 다시 보낸다
import axios from 'axios';
import { backupsUrls, pruneBody, type BackupsView, type PruneResult } from './adminView';

/** 백업 정리 칸의 상태(AdminPage 가 쥔다) — 열림 · 미리 보기 · 지우는 중 · 결과 · 오류 */
export interface BackupsPanel {
  open: boolean;
  loading: boolean;
  plan: BackupsView | null;
  busy: boolean;
  result: PruneResult | null;
  error: string | null;
}
export const CLOSED_BACKUPS: BackupsPanel = { open: false, loading: false, plan: null, busy: false, result: null, error: null };

export interface BackupsIo {
  get?: (url: string) => Promise<unknown>;
  post?: (url: string, body: unknown) => Promise<unknown>;
}

export async function fetchBackups(io: BackupsIo = {}): Promise<BackupsView> {
  const get = io.get ?? ((url: string) => axios.get<BackupsView>(url).then((r) => r.data));
  return (await get(backupsUrls().preview)) as BackupsView;
}

export async function pruneBackupsNow(plan: BackupsView, io: BackupsIo = {}): Promise<PruneResult> {
  const post = io.post ?? ((url: string, body: unknown) => axios.post<PruneResult>(url, body).then((r) => r.data));
  return (await post(backupsUrls().prune, pruneBody(plan))) as PruneResult;
}
