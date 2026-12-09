// 흐름 폴링 판정 — 2026-09-18 측정이 드러낸 낭비를 고정한다.
//
// 구멍: App.tsx 의 폴링 useEffect 의존성이 [selectedWorkspace] 뿐이고 tab 이 없어서,
// Reports·Tech·Guides 를 보는 동안에도 5초마다 흐름 데이터를 받아왔다. 한 주기 262KB,
// 그중 messages 가 250.9KB(96%). 탭 하나당 188MB/시간 · 실제 이벤트는 시간당 약 2건.
//
// 이 테스트가 지키는 것: **그 데이터를 읽지 않는 탭에서는 부르지 않는다.**
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { shouldPollFlow, FLOW_DATA_TABS, MACHINES_POLL_MS, SAFETY_NET_MS } from '../src/pollPolicy';
// 탭 목록 = 메뉴 정본(11-06 — 옛 손 목록은 Files · Machines · 접속 기기가 빠진 채 낡아 있었다)
import { TABS } from '../src/nav/menu';

describe('흐름 폴링 — 읽는 탭에서만 부른다', () => {
  test('⭐ Flow 탭에서는 부른다', () => {
    assert.equal(shouldPollFlow('flow', 'mcp_hub'), true);
  });

  test('⭐ 나머지 탭 전부에서 안 부른다 — 이게 없어서 188MB/시간이 흘렀다', () => {
    const polling = TABS.filter((t) => t !== 'flow').filter((t) => shouldPollFlow(t, 'mcp_hub'));
    assert.deepEqual(polling, [], `이 탭들이 흐름 데이터를 안 읽는데 부르고 있다: ${polling.join(', ')}`);
  });

  test('워크스페이스가 없으면 Flow 탭이어도 안 부른다 — 부를 대상이 없다', () => {
    assert.equal(shouldPollFlow('flow', null), false);
    assert.equal(shouldPollFlow('flow', undefined), false);
    assert.equal(shouldPollFlow('flow', ''), false);
  });

  test('⛔ 빈손 금지 — 목록이 비면 아무 탭도 못 부른다(공허한 초록 방지)', () => {
    assert.ok(FLOW_DATA_TABS.length > 0, 'FLOW_DATA_TABS 가 비면 Flow 탭조차 안 돈다');
    assert.ok(FLOW_DATA_TABS.includes('flow'), 'Flow 탭은 반드시 들어 있어야 한다');
  });

  test('모르는 탭 이름은 안 부른다 — 기본값이 "안전"이다', () => {
    assert.equal(shouldPollFlow('brand-new-tab', 'mcp_hub'), false);
  });
});

describe('⛔ 배선 게이트 — 판정이 맞아도 배선이 끊기면 소용없다', () => {
  // 왜 정적 게이트인가: 폴링은 `useEffect` 안에 있고, hub-ui 테스트는 SSR
  // (`renderToStaticMarkup`)이라 **효과를 실행하지 않는다**. 즉 "의존성 배열에서 `tab` 을
  // 빼면 옛 동작(모든 탭에서 폴링)으로 되돌아간다"를 런타임으로 잡을 수단이 없다.
  // 실제로 고장 주입에서 그 변경이 **어떤 테스트도 깨지 않는 것**을 확인했다.
  // 저장소 선례 그대로(`test/tx-immediate-gate.test.ts`) 소스를 읽어 단언한다.
  const APP = fileURLToPath(new URL('../src/App.tsx', import.meta.url));

  test('폴링 useEffect 의 의존성 배열에 tab 이 들어 있다', () => {
    const src = readFileSync(APP, 'utf8');
    const at = src.indexOf('shouldPollFlow(');
    assert.notEqual(at, -1, 'App.tsx 가 shouldPollFlow 를 안 쓴다 — 게이트가 볼 대상이 사라졌다');

    // 그 호출 이후 처음 나오는 useEffect 의존성 배열 `}, [...]);`
    const m = /\}\s*,\s*\[([^\]]*)\]\s*\)\s*;/.exec(src.slice(at));
    assert.ok(m, 'shouldPollFlow 뒤에서 useEffect 의존성 배열을 못 찾았다 — 게이트를 고칠 것');
    const deps = m[1].split(',').map((d) => d.trim()).filter(Boolean);

    assert.ok(
      deps.includes('tab'),
      `폴링 useEffect 의존성에 tab 이 없다 — 탭을 바꿔도 효과가 다시 안 돌아 ` +
        `모든 탭에서 폴링하던 옛 동작으로 되돌아간다. 현재 의존성: [${deps.join(', ')}]`,
    );
    assert.ok(deps.includes('selectedWorkspace'), `워크스페이스 의존성이 빠졌다: [${deps.join(', ')}]`);
  });
});

describe('갱신 주기 — 한곳(pollPolicy.ts · 리포트 #2211 §06 · 묶음 G2 · 11-13)', () => {
  // 안전망 60초를 다섯 자리가 · 머신 15초를 두 자리가 저마다 숫자로 적었다(메인 화면은 주석으로 "Machines 탭과 같다") — 하나만 바꾸면 갈라진다.
  // 값 자체(60초 이상 · 15초)는 live-policy.test.ts 가 본다 — 여기서는 "같은 출처"만.
  const SITES: Record<string, Array<'SAFETY_NET_MS' | 'MACHINES_POLL_MS'>> = {
    '../src/auth/useAuthWaiting.ts': ['SAFETY_NET_MS'],
    '../src/components/explorer/AgentDetail.tsx': ['SAFETY_NET_MS'],
    '../src/components/main/mainData.ts': ['SAFETY_NET_MS', 'MACHINES_POLL_MS'],
    '../src/live/workspaceList.ts': ['SAFETY_NET_MS'],
    '../src/hooks/usePolledResource.ts': ['SAFETY_NET_MS'],
    '../src/components/machines/MachinesPage.tsx': ['MACHINES_POLL_MS'],
  };
  const NUMBERS = { SAFETY_NET_MS: /\b(60_000|60000)\b/, MACHINES_POLL_MS: /\b(15_000|15000)\b/ };

  test('⭐ 일곱 자리가 pollPolicy 의 상수를 가져다 쓰고 · 그 주기를 숫자로 다시 적지 않는다', () => {
    assert.ok(SAFETY_NET_MS > 0 && MACHINES_POLL_MS > 0);
    for (const [rel, names] of Object.entries(SITES)) {
      const src = readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8');
      const code = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
      const imp = /import \{([^}]*)\} from '(?:\.\.\/)+pollPolicy'/.exec(code);
      assert.ok(imp, `${rel} 가 pollPolicy 에서 가져오지 않는다`);
      const rest = code.slice(imp.index + imp[0].length);
      for (const n of names) {
        assert.ok(imp[1].split(',').map((s) => s.trim()).includes(n), `${rel} 가 ${n} 를 안 가져온다`);
        assert.match(rest, new RegExp(`\\b${n}\\b`), `${rel} 가 ${n} 를 가져오고 안 쓴다`);
        assert.doesNotMatch(rest, NUMBERS[n], `${rel} 에 ${n} 와 같은 주기 숫자가 남았다 — pollPolicy.ts 로`);
      }
    }
  });
});
