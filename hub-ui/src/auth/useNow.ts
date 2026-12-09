// 이 간격마다 다시 그리는 시계(켜져 있을 때만) — 흐르는 숫자는 줄마다 작은 컴포넌트가 이것을 써서 그 줄만 다시 그린다
// (머리줄 시계 SessionCountdown.tsx · 접속 기기 탭의 남은 시간 · 11-07 F2 에서 나와 11-09 개편이 같이 쓴다).
import { useEffect, useState } from 'react';

export function useNow(ms = 1000, active = true): number {
  const [t, setT] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    const h = setInterval(() => setT(Date.now()), ms);
    return () => clearInterval(h);
  }, [ms, active]);
  return t;
}
