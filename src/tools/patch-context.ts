import { z } from 'zod';
import { db } from '../db';
import { sharedContext, workspaces } from '../db/schema';
import { eq, and } from 'drizzle-orm';
import { touchAgent } from '../agents/liveness';
import { captureSnapshot } from '../context/snapshots';
import { nextRowTime } from '../context/summary-axis';
import { indexContextKey } from '../search/store';
import { valueContractViolation } from '../context/value-contract';
import { nearMissFields } from '../context/near-miss';
import { parseValue } from '../context/json-view';
import { countLiteral, replaceLiteral } from '../context/literal';
import { CONTEXT_VALUE_MAX_CHARS, valueTooLarge } from '../context/value-limit';
import { RESPONSE_SAFE_CHARS } from './response-budget';
import { ok, err } from './_response';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { log } from '../util/log';
import { EV } from '../util/log-events';
import { tr } from '../i18n';

// 공유 컨텍스트 부분 편집 — **전체 치환만** 한다.
//
// ■ 이전 설계가 왜 실패했나 (2026-07-20 도입 → 2026-08-04 롤백)
// 옛 patch_context는 old_text가 유일할 때만 치환하고, 여러 곳이면 거부하며
// "주변 문맥을 더 붙여 유일하게 만드세요"라고 안내했다. 시킨 대로 `draft`를
// `"status":"draft"`로 좁히면 **다른 곳의 draft는 그대로 남는데**, 허브는 짧은 형태를
// 모르니 잔여를 보고할 수도 없다. 그리고 응답은 replaced: 1 — 완료로 보였다.
// 기본값·안내문·성공보고 셋이 합성되어 조용한 부분 수정을 만들었다.
// 버그가 아니라 **설계가 실제 사용 환경과 안 맞았던 것**이다: 라이브 실측으로 편집 후보의
// **26.9%**(5,870쌍 중 1,580)가 값 안에서 2회 이상 나오고, 값 기준으로는 **124개 중 82개
// (66.1%)**가 그런 토큰을 하나 이상 갖는다. "유일해야 한다"는 전제가 **네 번에 한 번 이상**
// 틀리고, 값 셋 중 둘에는 그 함정이 어딘가 있다.
//
// ⚠️ **재현 정의**(2026-08-13 라이브 hub.db · 이게 없으면 다음 사람이 다시 못 센다):
//   모집단 = shared_context 의 (값, 후보토큰) 쌍.
//   후보토큰 = JSON 값이면 리프 문자열, 평문이면 공백으로 나눈 단어 중
//              길이 4~24 · 공백/따옴표/역슬래시 없는 것 — scripts/verify-live-copy.ts(11-13 걷음 ·
//              `git show 27b9246:scripts/verify-live-copy.ts`)의 치환 대상 탐색 규칙과 **동일**하게 잡았다(규칙을 두 곳에 다르게 적지 않으려고).
//   이전 주석은 "편집 대상 517개 중 44%"라고 적었는데 **모집단 정의가 남지 않아 재현 불가**였다
//   (context_snapshots 는 값만 남기고 old_text 를 안 남긴다). 적대 검증에서 지적돼 교체했다.
//
// ■ 그래서 이번엔 기능을 더하지 않고 **선택지를 없앤다**
// 원칙: 내용 맥락을 확인하고 고르는 것이 아니라면 기본값은 무조건 전체 업데이트다.
// 도구가 "어느 하나를 고를지"를 스스로 판단할 수 없으면, 그 판단을 호출자에게 미루는
// 순간 부분 수정이 기본 경로가 된다. 그래서 occurrence(n번째 고르기)는 두지 않는다 —
// 정밀도를 높여도 기본 경로가 부분 수정이면 같은 사고가 다시 난다.
// "N개 중 하나만"이 정말 필요하면 get_context(keys_only/paths)로 정확히 읽고
// set_context로 전체를 쓴다 — 조용히 절반만 끝날 수 없는 경로다.
//
// ■ 검사는 **사전 조건 / 사후 조건**뿐이다 — "무엇을 바꾸는지"는 판단하지 않는다
//   사전(어기면 거부, 아무것도 안 씀):
//     · 워크스페이스·키 존재 · old_text 비어있지 않음 · old_text !== new_text
//     · 출현 수 === expected_count  (호출자가 선언한 개수와 실제가 같아야 한다)
//   사후(어기면 **롤백 후** 거부 — 스냅샷까지 되돌린다):
//     · 값 계약: 결과가 '{' 로 시작하면 유효 JSON (set_context와 동일 규칙)
//     · JSON 보존: 원래 유효 JSON이던 값은 치환 후에도 유효 (계약의 '[' 면제 구멍을 닫는다)
//     · 스냅샷이 실제로 남았는가 · 정확히 한 행에 반영됐는가
//
// ⛔ **내용을 판정하는 검사는 두지 않는다.** 한때 "키 이름이 바뀌면 거부"(key-shape.ts)를
// 넣었다가 뺐다. 이유 둘: (1) set_context 로는 키 이름을 자유롭게 바꿀 수 있어 **우회로가
// 열려 있으므로** 시스템의 안전 속성이 아니라 이 툴에만 건 제약이었다. (2) 구조를 판정하려면
// 구조에 대해 옳아야 하는데, 배열 인덱스를 키로 취급해 라이브 JSON 70%에서 리스트 편집을
// "키 이름이 바뀝니다"라는 **거짓 사유로** 거부했다(적대 검증에서 재현).
// 무엇을 바꿀지는 호출자가 정하고, 허브는 **선언한 개수대로 정확히** 바꾼 뒤 되돌릴 수단을 남긴다.
//
// 치환은 split/join으로 한다. String.replace는 검색이 리터럴이어도 **치환 문자열의
// $& $` $' $$ 를 확장**해 값을 조용히 망가뜨린다(실측: "A$&B" -> "AdraftB").
//
// ⚠️ 값-CAS(읽은 바이트를 WHERE에)는 **의도적으로 두지 않는다.** 처음엔 넣었다가 뺐다.
// 실측(2026-08-12): 아래 트랜잭션이 읽기와 쓰기를 묶으므로 다른 연결이 중간에 커밋하면
// SQLite가 'database is locked'로 던져 트랜잭션째 롤백된다 — CAS 조건은 평가되기 전이다.
// 고장 주입으로도 확인했다: CAS를 빼도 테스트 18/18이 그대로 통과했다(= 어떤 테스트도
// 그 가지를 지나지 않았다). 동시 수정으로부터 지켜주는 것은 CAS가 아니라 **트랜잭션**이고,
// 테스트가 지나지 않는 가지를 "혹시 몰라서" 남기지 않는다.
//
// summary·owner_id는 보존한다(편집은 재저작이 아님 — set_feature_guide의 author 보존과 같은 취지).
//
// 못 찾음(patch_text_not_found)에는 **비슷한 자리 후보**를 싣는다(2026-10-23 · src/context/near-miss.ts) — 읽을 자리를 알려
// 줄 뿐 고르지도 고치지도 않는다(후보로 치환하면 위 "선택지를 없앤다"를 되돌리는 것이다). 트랜잭션 밖에서 센다.

/** 값이 파싱 가능한 JSON 객체/배열인가 — 컨텍스트 값의 판정 하나(src/context/json-view.ts parseValue · 비슷한 자리 후보와 같은 답). */
const isJson = (v: string): boolean => parseValue(v).isJson;

/**
 * 사후 조건 위반 — **throw 해야 스냅샷까지 롤백**된다(return 은 이미 쓴 것을 되돌리지 못한다).
 * 여기 오는 것은 호출자의 잘못이 아니라 허브 내부의 불일치이므로, 조용히 넘기지 않고 거부한다.
 */
class PostconditionFailed extends Error {
  constructor(public readonly detail: string) {
    super(detail);
  }
}

type PatchOutcome =
  | { kind: 'ok'; replaced: number; oldSize: number; newSize: number; at: string }
  | { kind: 'err'; code: string; message: string; details?: Record<string, unknown>; nearMissIn?: string };

export function registerPatchContext(server: McpServer) {
  server.registerTool(
    'patch_context',
    {
      title: 'Patch Context (전체 치환)',
      description:
        '공유 컨텍스트 값에서 old_text를 찾아 **나타나는 모든 곳을** new_text로 바꿉니다(부분 치환은 없습니다). ' +
        '큰 문서에서 문구를 고칠 때 값 전체를 다시 보내지 않아도 됩니다.\n' +
        '**expected_count는 필수입니다** — 몇 곳을 바꿀 생각인지 넣으세요. ' +
        '실제 개수와 다르면 **실제 수를 알려주며 거부**하고 아무것도 쓰지 않으므로, ' +
        '"3곳인 줄 알았는데 7곳이었다"가 조용히 지나가지 않습니다.\n' +
        `세는 방법: get_context 로 읽어 셉니다 — 한 응답은 허브 응답 한도(${RESPONSE_SAFE_CHARS.toLocaleString()}자) 안으로 잘리므로(max_chars 를 올려도) ` +
        '큰 값은 next_offset 으로 이어 읽어야 다 셀 수 있습니다. 개수를 모르면 한 번 불러 거부 응답의 actual_count 를 보고, ' +
        '그 곳이 모두 바꿀 곳일 때만 그 수로 다시 부릅니다. ' +
        'keys_only/paths 로는 셀 수 없습니다 — old_text는 **원본 바이트**에 매칭되는데 그 모드들은 ' +
        '파싱해 재직렬화한 내용을 돌려주므로 세어도 수가 맞지 않습니다.\n' +
        '거부되는 경우: 찾는 문구가 없음 / 개수 불일치 / old_text와 new_text가 같음 / ' +
        '**치환 결과가 깨진 JSON**(원래 JSON이었던 값이 파싱 불가가 되는 경우 포함) / ' +
        `**치환 결과가 ${CONTEXT_VALUE_MAX_CHARS.toLocaleString()}자를 넘음**(value_too_large — 나눠 쓰는 법은 set_context 설명). ` +
        '그 밖에는 선언한 개수대로 그대로 바꿉니다 — 무엇을 바꾸는지는 호출자가 판단합니다.\n' +
        '⚠️ 이 툴은 **호출 시점의 값**을 기준으로 셉니다 — 당신이 get_context로 읽은 뒤 다른 에이전트가 ' +
        '값을 바꿨더라도, 새 값에서 개수가 우연히 맞으면 그대로 치환됩니다. 남의 수정을 덮어쓰지 않으려면 ' +
        '호출 직전에 get_context로 다시 읽으세요. ' +
        '거부는 아무것도 쓰지 않으며, 성공 시 직전 값은 자동 스냅샷됩니다(list_context_snapshots로 복구 가능). ' +
        'summary와 owner_id는 보존됩니다.\n' +
        '한 곳만 고쳐야 한다면 이 툴이 아니라 get_context로 정확히 읽고 set_context로 전체를 쓰세요.',
      inputSchema: {
        key: z.string().describe('컨텍스트 키'),
        workspace: z.string().describe('워크스페이스 ID'),
        old_text: z.string().describe('찾을 문구(빈 문자열 불가). 공백·줄바꿈까지 정확히 일치해야 합니다'),
        new_text: z.string().describe('바꿀 문구. 빈 문자열이면 해당 구간 삭제. $ 기호는 그대로 저장됩니다'),
        expected_count: z
          .number()
          .int()
          .min(1)
          .describe('바꿀 곳의 개수(필수). 실제와 다르면 실제 수를 알려주며 거부합니다'),
        owner_id: z.string().optional().describe('수행 에이전트 ID(선택, liveness 갱신용). 소유자는 변경되지 않음'),
      },
    },
    async ({ key, workspace, old_text, new_text, expected_count, owner_id }) => {
      if (owner_id) touchAgent(owner_id);

      if (old_text === '') {
        return err(
          'invalid_old_text',
          tr`old_text는 빈 문자열일 수 없습니다(모든 위치에 매칭되어 안전하지 않습니다). ` +
            tr`바꾸려는 문구를 그대로 넣으세요 — 값 전체를 갈아엎을 생각이면 set_context를 쓰세요.`,
        );
      }

      // old_text === new_text 는 값을 하나도 바꾸지 않지만, 막지 않으면 **파괴적 쓰기로 취급**되어
      // 스냅샷을 한 칸 소모한다. 키당 5칸이므로 무변경 호출 5번이면 진짜 복구 지점이 전부 밀려난다
      // (적대 검증에서 재현: 실제 편집 5회분 이력이 현재 값 사본 5개로 대체됨).
      // 게다가 응답이 실제 편집과 바이트 단위로 구별되지 않아 replaced:1 이 "고쳤다"로 읽힌다 —
      // 이 파일이 없애려던 실패 형태 그 자체다.
      // 출현이 1회 이상이고 old_text !== new_text 이면 결과는 반드시 달라지므로, 여기서 한 번만 막으면 된다.
      if (old_text === new_text) {
        return err(
          'patch_noop',
          tr`old_text와 new_text가 같아 바뀔 것이 없습니다. 아무것도 쓰지 않았습니다` +
            tr`(무변경 쓰기도 스냅샷을 소모해 복구 이력을 밀어내므로 막습니다). ` +
            tr`new_text에 바꾸려던 내용이 제대로 들어갔는지 확인하세요 — ` +
            tr`값이 이미 원하는 상태라면 아무것도 하지 않아도 됩니다.`,
        );
      }

      const ws = db.select().from(workspaces).where(eq(workspaces.id, workspace)).get();
      if (!ws) {
        return err('workspace_not_found', tr`워크스페이스 ${workspace}가 존재하지 않습니다.`);
      }

      const now = new Date().toISOString();

      // 읽기 -> 세기 -> 검사 -> 스냅샷 -> 쓰기를 **한 트랜잭션**으로. 세는 시점과 쓰는 시점 사이에
      // 값이 바뀌면 expected_count 확인이 "이미 사라진 값에 대한 확인"이 되므로, 이 원자성이
      // 있어야 그 숫자가 의미를 갖는다(동시 수정을 막는 것이 바로 이것이다 — 값-CAS가 아니다).
      // 검사들은 전부 쓰기 **전에** 끝나므로 반환으로 종료한다 — 쓴 것이 없어 되돌릴 것도 없다.
      // ⚠️ behavior: 'immediate' 필수 — drizzle 기본 BEGIN DEFERRED 는 읽기→쓰기 승격 시
      // busy handler 없이 즉시 BUSY 를 낸다(set-context.ts 주석의 실측 참고).
      // 이 툴은 트랜잭션 안 CPU 구간(대형 값 split/join + JSON.parse)이 넓어 창이 가장 크다.
      let outcome: PatchOutcome;
      try {
        outcome = db.transaction((): PatchOutcome => {
        const row = db
          .select()
          .from(sharedContext)
          .where(and(eq(sharedContext.key, key), eq(sharedContext.workspaceId, workspace)))
          .get();
        if (!row) {
          return {
            kind: 'err',
            code: 'context_not_found',
            message: tr`컨텍스트 키 "${key}"가 워크스페이스 ${workspace}에 없습니다.`,
          };
        }

        const before = row.value ?? '';
        // 리터럴 매칭(정규식 아님) — 겹치지 않는 출현 수(split 길이 - 1 과 같은 값). ⛔ split 으로 세지 마라 — 긴 old_text 면
        // 값 × 바늘 길이로 커져 16MB 값에서 수십 초 동안 이 쓰기 트랜잭션 · 허브 전체가 멈췄다(src/context/literal.ts).
        const occurrences = countLiteral(before, old_text);

        if (occurrences === 0) {
          return {
            kind: 'err',
            code: 'patch_text_not_found',
            message:
              tr`old_text를 "${key}" 값에서 찾지 못했습니다(공백·줄바꿈까지 정확히 일치해야 합니다). ` +
              tr`get_context로 현재 값을 다시 읽어 정확한 문구를 확인하세요.`,
            nearMissIn: before, // 후보는 잠금을 푼 뒤에 센다(아래)
          };
        }

        if (occurrences !== expected_count) {
          return {
            kind: 'err',
            code: 'patch_count_mismatch',
            message:
              tr`old_text는 ${occurrences}곳에 있습니다(요청한 개수 ${expected_count}곳). 아무것도 바꾸지 않았습니다. ` +
              tr`정말 ${occurrences}곳을 모두 바꿀 생각이면 expected_count=${occurrences}로 다시 호출하고, ` +
              tr`아니라면 get_context로 값을 확인하세요.`,
            details: { actual_count: occurrences, expected_count },
          };
        }

        // 리터럴 치환 — String.replace는 new_text의 $ 패턴을 확장하므로 쓰지 않는다. split/join 과 바이트까지 같은 값(긴 바늘은 KMP).
        const after = replaceLiteral(before, old_text, new_text);

        // ── 크기 상한 (set_context 와 같은 한도 · src/context/value-limit.ts) — 값 계약의 JSON.parse 보다 먼저(큰 값을 파싱하지 않게) ──
        const tooLarge = valueTooLarge(after.length, '치환 결과가');
        if (tooLarge) return { kind: 'err', code: 'value_too_large', message: tooLarge.message, details: tooLarge.extra };

        // ── 사후 조건 1: 값 계약 (set_context와 동일 규칙) ──
        const violation = valueContractViolation(after);
        if (violation) {
          return {
            kind: 'err',
            code: 'value_contract_violation',
            message:
              tr`치환 결과가 '{'로 시작하는데 유효한 JSON이 아닙니다: ${violation}\n` +
              tr`아무것도 바꾸지 않았습니다. old_text/new_text가 JSON 구조를 깨뜨리는지 확인하세요.`,
          };
        }

        // ── 사후 조건 2: JSON이던 값은 JSON으로 남는다 ──
        // 값 계약은 '{' 로 시작하는 값만 본다('[' 는 라이브 유일 사례가 산문이라 면제). 그래서
        // 최상위 배열이 치환으로 깨지는 것을 계약이 못 잡는다. 여기서는 **before 가 이미 유효
        // JSON이었는지 알고 있으므로** 오탐 위험 없이 그 구멍을 닫을 수 있다 — 새 규칙이 아니라
        // 계약의 의도("깨진 JSON을 저장하지 않는다")를 아는 정보로 끝까지 적용하는 것이다.
        if (isJson(before) && !isJson(after)) {
          return {
            kind: 'err',
            code: 'json_broken',
            message:
              tr`치환 전 값은 유효한 JSON이었는데 치환 결과가 파싱되지 않습니다. 아무것도 바꾸지 않았습니다. ` +
              tr`old_text/new_text가 따옴표·괄호·쉼표를 걸치는지 확인하세요.`,
          };
        }

        // 여기서부터 쓰기. 직전 값을 먼저 보관한다(같은 트랜잭션이라 아래에서 throw 하면 함께 롤백된다).
        // reason 은 **자기 툴 이름**이어야 한다 — 이게 스냅샷 행의 유일한 출처 컬럼이라
        // 'set_context'로 적으면 "전체 덮어쓰기가 있었다"는 거짓 이력이 남는다.
        // 라이브에 옛 patch_context 가 남긴 행이 이미 27건 있어(schema.ts:88 참고) 이름도 일치한다.
        captureSnapshot(workspace, key, 'patch_context');
        // (여기에 "스냅샷이 실제로 남았나" 검사를 넣었다가 뺐다 — 같은 트랜잭션에서 행을 방금
        //  읽었으므로 false 가 될 수 없고, 고장 주입에서도 그 가지를 지나는 테스트가 0이었다.
        //  값-CAS 를 뺀 것과 같은 이유다: 검증되지 않는 가지를 혹시 몰라서 남기지 않는다.)

        // The value axis rises even in the same ms as the previous write (summary-axis.ts) — otherwise the stale-summary
        // signal (value newer than summary) is lost
        const at = nextRowTime(row.updatedAt, row.summaryUpdatedAt, now);
        const res = db
          .update(sharedContext)
          .set({ value: after, updatedAt: at }) // summary·ownerId는 건드리지 않음(보존)
          .where(and(eq(sharedContext.key, key), eq(sharedContext.workspaceId, workspace)))
          .run();

        // ── 사후 조건 3: 정확히 한 행에 반영됐는가 ──
        // 0이면 쓰기가 사라진 것이고, 2 이상이면 WHERE 가 워크스페이스 경계를 넘은 것이다.
        // 올바른 코드에서는 (key, workspace) 가 PK 라 항상 1이지만, **이 가지는 남긴다** —
        // 적대 검증이 "읽기에서 워크스페이스 필터가 빠져도 테스트가 못 잡는다"를 실증했고,
        // 그 고장이 들어오면 이 검사가 **남의 워크스페이스 오염을 거부로 바꾼다**(고장 주입 K4로 확인).
        // 스냅샷 검사와 달리 막는 대상이 실재하는 버그 부류다.
        if (res.changes !== 1) throw new PostconditionFailed(`rows_affected_${res.changes}`);

        // 검색 색인 — 사후 조건을 **전부 통과한 뒤에** 갱신한다. 위에서 throw 하면 같은 트랜잭션이라
        // 색인도 함께 롤백되지만, 순서를 지켜 두면 "거부된 쓰기가 색인만 바꿨다"가 애초에 성립하지 않는다.
        indexContextKey(workspace, key, after);

        return { kind: 'ok', replaced: occurrences, oldSize: before.length, newSize: after.length, at };
        }, { behavior: 'immediate' });
      } catch (e) {
        if (e instanceof PostconditionFailed) {
          // 스냅샷·쓰기가 전부 롤백된 상태다. 사실대로 거부하고 원인을 남긴다.
          log(EV.context.patchPostconditionFailed, { detail: e.detail, workspace, key });
          return err(
            'patch_postcondition_failed',
            tr`쓰기 직후 검사가 통과하지 못해 되돌렸습니다(${e.detail}). 값은 바뀌지 않았습니다. ` +
              tr`get_context로 현재 값을 확인하세요.`,
            { detail: e.detail },
          );
        }
        throw e;
      }

      if (outcome.kind === 'err') {
        if (outcome.code === 'value_too_large') {
          log(EV.context.valueTooLarge, { tool: 'patch_context', workspace, key, size: outcome.details?.size, by: owner_id });
        }
        // 못 찾음이면 비슷한 자리 후보 — 쓴 것이 없어 트랜잭션을 닫은 뒤에 세도 같은 값이다(쓰기 잠금을 쥐고 세지 않는다)
        const extra =
          outcome.nearMissIn === undefined
            ? outcome.details
            : nearMissFields(outcome.nearMissIn, old_text, { error: outcome.code, message: outcome.message });
        return err(outcome.code, outcome.message, extra);
      }

      log(EV.context.patched, { workspace, key, replaced: outcome.replaced, by: owner_id });
      return ok({
        key,
        workspace,
        action: 'patched',
        replaced: outcome.replaced,
        updated_at: outcome.at,
        old_size: outcome.oldSize,
        new_size: outcome.newSize,
      });
    },
  );
}
