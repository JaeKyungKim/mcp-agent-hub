// 설치 꾸러미의 압축 한 파일 — .zip 쓰기 · 읽기(Node 기본 모듈만 · 새 의존성 없음 · ADR-005 ③ · scripts/build-package.ts 가 쓴다).
// 왜 zip: Windows 는 탐색기 · 기본 tar(bsdtar · `tar -xf x.zip`)가 그대로 푼다(받는 PC 에 도구가 없어도 된다). Linux · macOS 꾸러미는
//   .tar.gz(scripts/package/tar.ts — 실행 비트를 싣는다 · 12-05 #3452 2단계) — 어느 꼴인지는 build-package.ts archiveKind.
// 꼴: PKZIP 2.0 — 파일마다 deflate(작아지지 않으면 저장) · CRC-32(zlib.crc32) · 이름 UTF-8 표시(비트 11) · 폴더 항목 없음(푸는 쪽이 만든다) ·
//   zip64 없음(4GB · 65535 항목 밑에서만 — 넘으면 던진다). **같은 입력이면 같은 바이트**: 항목 차례 = 이름순 · 시각 = 준 값 하나(커밋 시각) ·
//   만든 OS = MS-DOS · 바깥 속성 0 → 압축의 sha256 이 판마다 다시 잰 값과 같다.
import { closeSync, openSync, readFileSync, writeSync } from 'node:fs';
import { crc32, deflateRawSync, inflateRawSync } from 'node:zlib';

const LOCAL = 0x04034b50;
const CENTRAL = 0x02014b50;
const END = 0x06054b50;
const UTF8 = 0x0800;

/** DOS 시각 · 날짜(UTC 칸으로 — 어디서 만들어도 같게) */
function dosTime(d: Date): { time: number; date: number } {
  const y = Math.max(1980, d.getUTCFullYear());
  return {
    time: (d.getUTCHours() << 11) | (d.getUTCMinutes() << 5) | Math.floor(d.getUTCSeconds() / 2),
    date: ((y - 1980) << 9) | ((d.getUTCMonth() + 1) << 5) | d.getUTCDate(),
  };
}

export interface ZipEntry {
  /** 압축 안 이름(슬래시) */
  name: string;
  /** 디스크의 파일 */
  file: string;
}

/** entries 를 이름순으로 zip 에 쓴다 — 돌려주는 것 = 쓴 바이트 수 */
export function writeZip(zipPath: string, entries: ZipEntry[], mtime: Date): number {
  const list = [...entries].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  if (list.length > 0xffff) throw new Error(`항목이 ${list.length}개 — zip64 없이 쓸 수 있는 수를 넘는다`);
  const { time, date } = dosTime(mtime);
  const fd = openSync(zipPath, 'w');
  let off = 0;
  const put = (b: Buffer) => {
    writeSync(fd, b);
    off += b.length;
  };
  const central: Buffer[] = [];
  try {
    for (const e of list) {
      if (!e.name || e.name.startsWith('/') || e.name.includes('\\') || e.name.split('/').includes('..')) throw new Error(`zip 안 이름이 이상하다: ${e.name}`);
      const data = readFileSync(e.file);
      const packed = deflateRawSync(data, { level: 9 });
      const [method, body] = packed.length < data.length ? [8, packed] : [0, data];
      const name = Buffer.from(e.name, 'utf8');
      const crc = crc32(data);
      if (off > 0xffffffff || data.length > 0xffffffff) throw new Error('4GB 를 넘는다 — zip64 없음');
      const h = Buffer.alloc(30);
      h.writeUInt32LE(LOCAL, 0);
      h.writeUInt16LE(20, 4);
      h.writeUInt16LE(UTF8, 6);
      h.writeUInt16LE(method, 8);
      h.writeUInt16LE(time, 10);
      h.writeUInt16LE(date, 12);
      h.writeUInt32LE(crc, 14);
      h.writeUInt32LE(body.length, 18);
      h.writeUInt32LE(data.length, 22);
      h.writeUInt16LE(name.length, 26);
      h.writeUInt16LE(0, 28);
      const at = off;
      put(h);
      put(name);
      put(body);
      const c = Buffer.alloc(46);
      c.writeUInt32LE(CENTRAL, 0);
      c.writeUInt16LE(20, 4); // 만든 쪽 = MS-DOS · 2.0
      c.writeUInt16LE(20, 6);
      c.writeUInt16LE(UTF8, 8);
      c.writeUInt16LE(method, 10);
      c.writeUInt16LE(time, 12);
      c.writeUInt16LE(date, 14);
      c.writeUInt32LE(crc, 16);
      c.writeUInt32LE(body.length, 20);
      c.writeUInt32LE(data.length, 24);
      c.writeUInt16LE(name.length, 28);
      c.writeUInt32LE(at, 42);
      central.push(c, name);
    }
    const cdAt = off;
    for (const b of central) put(b);
    const end = Buffer.alloc(22);
    end.writeUInt32LE(END, 0);
    end.writeUInt16LE(list.length, 8);
    end.writeUInt16LE(list.length, 10);
    end.writeUInt32LE(off - cdAt, 12);
    end.writeUInt32LE(cdAt, 16);
    put(end);
  } finally {
    closeSync(fd);
  }
  return off;
}

/** zip 을 읽는다(이 파일이 쓴 꼴 — 저장 · deflate) — 이름 → 내용 · CRC 가 틀리면 던진다 */
export function readZip(zipPath: string): Map<string, Buffer> {
  const buf = readFileSync(zipPath);
  let e = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 0xffff); i--)
    if (buf.readUInt32LE(i) === END) {
      e = i;
      break;
    }
  if (e < 0) throw new Error('zip 끝 표시가 없다');
  const count = buf.readUInt16LE(e + 10);
  let p = buf.readUInt32LE(e + 16);
  const out = new Map<string, Buffer>();
  for (let n = 0; n < count; n++) {
    if (buf.readUInt32LE(p) !== CENTRAL) throw new Error(`가운데 목록 ${n} 이 깨졌다`);
    const method = buf.readUInt16LE(p + 10);
    const crc = buf.readUInt32LE(p + 16);
    const csize = buf.readUInt32LE(p + 20);
    const usize = buf.readUInt32LE(p + 24);
    const nlen = buf.readUInt16LE(p + 28);
    const xlen = buf.readUInt16LE(p + 30);
    const clen = buf.readUInt16LE(p + 32);
    const at = buf.readUInt32LE(p + 42);
    const name = buf.subarray(p + 46, p + 46 + nlen).toString('utf8');
    p += 46 + nlen + xlen + clen;
    if (buf.readUInt32LE(at) !== LOCAL) throw new Error(`${name} — 항목 머리가 깨졌다`);
    const start = at + 30 + buf.readUInt16LE(at + 26) + buf.readUInt16LE(at + 28);
    const body = buf.subarray(start, start + csize);
    const data = method === 8 ? inflateRawSync(body) : method === 0 ? Buffer.from(body) : null;
    if (!data) throw new Error(`${name} — 모르는 압축 방식 ${method}`);
    if (data.length !== usize || crc32(data) !== crc) throw new Error(`${name} — 크기 · CRC 가 다르다`);
    out.set(name, data);
  }
  return out;
}
