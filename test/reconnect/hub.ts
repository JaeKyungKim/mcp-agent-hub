// 격리 허브 — 시험대가 띄우고 끄는 허브 프로세스. 라이브(4000/4001·hub.db)는 건드리지 않는다.
// 새 DB(drizzle/*.sql 을 번호 순으로 적용 — test/setup-testdb.ts 와 같은 방식)에 지정 포트로 띄운다.
// 재기동 장면은 **새 허브를 다른 포트에 미리 띄워 두고** 중계기의 행선지를 바꾼다 — tsx 기동이 수 초라
// 포트가 닫혀 있는 시간(부재)을 1초 단위로 맞추려면 기동 시간을 부재에서 빼야 한다.
import { spawn, type ChildProcess } from 'node:child_process';
import { mkdirSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { isAbsolute, join, resolve } from 'node:path';
import Database from 'better-sqlite3';
import { expectRefused } from './fault-proxy';

/**
 * 부모 셸에서 물려받으면 격리 허브가 라이브 자리를 쓰거나 다르게 뜨는 변수 — 지우고 시험대가 정한 값만 준다.
 * (10-27 점검: hub.ts 가 안 정하는 변수는 그대로 흘렀다 — 예: HUB_TOKEN 이 셸에 있으면 격리 허브가 토큰을 요구했을 것)
 */
const INHERITED_HUB_ENV = /^(HUB_|DB_PATH$|LOG_DIR$|FEATURE_GUIDE_REPOS$|PORT_MCP$|PORT_API$)/;

/** 격리 허브의 환경 — 부모 환경에서 위 변수를 지우고(지운 **이름**만 돌려준다) 시험대 값 → 호출자 값 순으로 덮는다. 순수. */
export function isolatedHubEnv(
  parent: NodeJS.ProcessEnv,
  set: Record<string, string>,
  extra: Record<string, string> = {},
): { env: Record<string, string>; stripped: string[] } {
  const env: Record<string, string> = {};
  const stripped: string[] = [];
  for (const [k, v] of Object.entries(parent)) {
    if (v === undefined) continue;
    if (INHERITED_HUB_ENV.test(k)) stripped.push(k);
    else env[k] = v;
  }
  return { env: { ...env, ...set, ...extra }, stripped: stripped.sort() };
}

/** 이 시험대가 든 저장소(개발 폴더) — `--repo` 로 다른 커밋 폴더를 띄워도 라이브 자리는 이 저장소 기준이다 */
const HARNESS_REPO = resolve(__dirname, '..', '..');

/**
 * 격리 허브가 라이브 자리를 건드릴 설정이면 그 까닭을, 아니면 null — 순수.
 * ⛔ DB_PATH 가 비면 허브는 저장소의 hub.db(**라이브 DB**)를 연다 · TLS 를 켜고 HUB_TLS_DIR 이 없으면 저장소 옆 mcphub-tls/(**라이브
 * 인증서** — src/util/hub-tls.ts tlsDir)를 읽는다 · 저장소 옆 mcphub-files/ 는 라이브 파일 보관소다. 라이브 자리를 **정확히** 가리킬
 * 때만 거절한다 — 실험 스크립트들(test/auth-client · half-open-wsl)은 저장소 안 results/(gitignore)에 `hub.db` 를 둔다.
 */
export function isolationProblem(o: {
  repoDir: string;
  dbPath: string;
  filesDir: string;
  env: Record<string, string>;
}): string | null {
  const roots = [...new Set([resolve(o.repoDir), HARNESS_REPO])];
  const same = (p: string, q: string) => resolve(p).toLowerCase() === resolve(q).toLowerCase();
  const live = (p: string, rel: string[]) => roots.some((r) => same(p, join(r, ...rel)));
  if (!o.dbPath || !isAbsolute(o.dbPath))
    return `DB_PATH 가 비었거나 절대 경로가 아니다(${o.dbPath || '없음'}) — 허브가 라이브 hub.db 를 연다`;
  if (live(o.dbPath, ['hub.db'])) return `DB_PATH 가 라이브 DB 다(${o.dbPath})`;
  if (!o.filesDir || !isAbsolute(o.filesDir))
    return `HUB_FILES_DIR 이 비었거나 절대 경로가 아니다(${o.filesDir || '없음'})`;
  if (live(o.filesDir, ['..', 'mcphub-files'])) return `파일 폴더가 라이브 보관소다(${o.filesDir})`;
  if (o.env.HUB_TLS !== 'off') {
    const dir = o.env.HUB_TLS_DIR;
    if (!dir)
      return 'TLS 를 켰는데 HUB_TLS_DIR 이 없다 — 허브가 라이브 인증서(mcphub-tls/)를 읽는다';
    if (live(dir, ['..', 'mcphub-tls'])) return `HUB_TLS_DIR 이 라이브 인증서 폴더다(${dir})`;
  }
  return null;
}

/** 새 DB — 마이그레이션 파일을 번호 순으로 전부 적용한다. 적용한 파일 수를 돌려준다(0 이면 던진다). */
export function makeFreshDb(dbPath: string, drizzleDir: string): number {
  for (const suf of ['', '-wal', '-shm']) rmSync(dbPath + suf, { force: true });
  const files = readdirSync(drizzleDir)
    .filter((f) => /^\d{4}_.*\.sql$/.test(f))
    .sort();
  if (files.length === 0) throw new Error(`마이그레이션 파일이 없다: ${drizzleDir}`);
  const db = new Database(dbPath);
  for (const f of files) db.exec(readFileSync(join(drizzleDir, f), 'utf8'));
  // 처음부터 WAL 로 — 재기동 장면은 허브 둘(본 허브 + 미리 띄우는 새 허브)이 같은 DB 로 **동시에** 뜨는데, 둘 다
  // 기동 때 `journal_mode = WAL` 로 바꾸려 하면 서로 배타 잠금을 기다리는 교착이라 SQLite 가 기다리지 않고 한쪽을
  // SQLITE_BUSY 로 죽인다(10-09 AH6 에서 hub#1 이 `database is locked` 로 죽음). 이미 WAL 이면 바꿀 게 없어 잠금이 없다
  // (라이브 hub.db 도 WAL 이다).
  db.pragma('journal_mode = WAL');
  db.close();
  return files.length;
}

export interface HubLine {
  at: number;
  hub: string;
  text: string;
}

export interface HubInstanceOptions {
  /** 로그에 붙는 이름(`hub#1` 등) */
  tag: string;
  /** 허브 소스 위치 — 여기서 `node --import tsx src/index.ts` */
  repoDir: string;
  dbPath: string;
  filesDir: string;
  mcpPort: number;
  apiPort: number;
  env?: Record<string, string>;
  now: () => number;
  /** 줄을 모을 곳(여러 허브가 한 배열에 시간 순으로 쌓는다) */
  sink: HubLine[];
}

export class HubInstance {
  private child: ChildProcess | null = null;
  startedAt?: number;
  stoppedAt?: number;

  constructor(readonly opts: HubInstanceOptions) {}

  get tag(): string {
    return this.opts.tag;
  }

  get mcpPort(): number {
    return this.opts.mcpPort;
  }

  get pid(): number | undefined {
    return this.child?.pid;
  }

  /** 두 포트가 다 열렸다는 줄이 나올 때까지 기다린다. 라이브 자리를 건드릴 설정이면 띄우지 않고 던진다. */
  async start(timeoutMs = 60_000): Promise<void> {
    const { env } = isolatedHubEnv(
      process.env,
      {
        DB_PATH: this.opts.dbPath,
        PORT_MCP: String(this.opts.mcpPort),
        PORT_API: String(this.opts.apiPort),
        HUB_FILES_DIR: this.opts.filesDir,
        // 기본은 HTTP — 이 PC 에 허브 인증서(mcphub-tls/)가 있어도 켜지지 않게. TLS 허브(--tls hub)는 opts.env 가
        // HUB_TLS='' + HUB_TLS_DIR(시험 인증서)로 덮는다(src/util/hub-tls.ts)
        HUB_TLS: 'off',
        // 세션 요약(Active sessions · stream×N)을 증거로 쓰려고 5분 → 10초. 운영에선 설정하지 않는다.
        MCP_SUMMARY_INTERVAL_MS: '10000',
        API_SUMMARY_INTERVAL_MS: '10000',
      },
      this.opts.env,
    );
    const problem = isolationProblem({
      repoDir: this.opts.repoDir,
      dbPath: this.opts.dbPath,
      filesDir: this.opts.filesDir,
      env,
    });
    if (problem) throw new Error(`${this.tag} 를 띄우지 않는다 — ${problem}`);
    mkdirSync(this.opts.filesDir, { recursive: true });
    const child = spawn(process.execPath, ['--import', 'tsx', 'src/index.ts'], {
      cwd: this.opts.repoDir,
      env,
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    });
    this.child = child;
    const mcpReady = `MCP server listening on port ${this.opts.mcpPort}`;
    const apiReady = `Fastify server listening on port ${this.opts.apiPort}`;
    await new Promise<void>((resolve, reject) => {
      let ready = 0;
      const timer = setTimeout(
        () => reject(new Error(`${this.tag} 가 ${timeoutMs}ms 안에 안 떴다`)),
        timeoutMs,
      );
      const onLine = (text: string) => {
        if (text.includes(mcpReady)) ready |= 1;
        if (text.includes(apiReady)) ready |= 2;
        if (ready === 3) {
          clearTimeout(timer);
          this.startedAt = this.opts.now();
          resolve();
        }
      };
      this.collect(child.stdout, '', onLine);
      this.collect(child.stderr, '[stderr] ', () => {});
      child.once('exit', (code) => {
        clearTimeout(timer);
        if (ready !== 3) reject(new Error(`${this.tag} 가 뜨기 전에 죽었다(exit=${code})`));
      });
    });
  }

  /**
   * 프로세스를 죽인다 — Windows 에서 `kill()` 은 TerminateProcess 라 종료 처리기가 안 돈다(src/index.ts 의
   * shutdown 주석 · pm2 stop 과 같은 갑작스러운 죽음). 포트가 정말 닫혔는지 확인하고 돌아온다.
   */
  async stop(): Promise<void> {
    const child = this.child;
    if (!child) return;
    this.child = null;
    if (child.exitCode === null && child.signalCode === null) {
      const gone = new Promise((r) => child.once('exit', r));
      child.kill();
      await gone;
    }
    this.stoppedAt = this.opts.now();
    await expectRefused(this.opts.mcpPort);
  }

  private collect(
    stream: NodeJS.ReadableStream | null,
    prefix: string,
    onLine: (text: string) => void,
  ): void {
    if (!stream) return;
    let buf = '';
    stream.setEncoding('utf8');
    stream.on('data', (chunk: string) => {
      buf += chunk;
      let nl: number;
      while ((nl = buf.indexOf('\n')) >= 0) {
        const text = buf.slice(0, nl).replace(/\r$/, '');
        buf = buf.slice(nl + 1);
        if (!text) continue;
        this.opts.sink.push({ at: this.opts.now(), hub: this.tag, text: prefix + text });
        onLine(text);
      }
    });
  }
}
