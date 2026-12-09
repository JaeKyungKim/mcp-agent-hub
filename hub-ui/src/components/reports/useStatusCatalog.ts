// 상태 표(GET /reports/status-states) 받기 — 한 번 받아 모듈에 둔다(폴링하지 않는다).
import { useEffect, useState } from 'react';
import axios from 'axios';
import type { StatusCatalog } from './statusView';

// 상태 표는 서버 배포 사이에 바뀌지 않는다 — 한 번 받아 모듈에 둔다(폴링하지 않는다).
let catalogCache: StatusCatalog | null = null;
let catalogLoad: Promise<StatusCatalog> | null = null;

export function useStatusCatalog(): StatusCatalog | null {
  const [cat, setCat] = useState<StatusCatalog | null>(catalogCache);
  useEffect(() => {
    if (catalogCache) return;
    let alive = true;
    catalogLoad ??= axios
      .get<StatusCatalog>('/api/reports/status-states')
      .then((r) => (catalogCache = r.data));
    catalogLoad
      .then((c) => alive && setCat(c))
      .catch(() => {
        catalogLoad = null; // 다음 마운트에 다시 시도
      });
    return () => {
      alive = false;
    };
  }, []);
  return cat;
}
