// TOTP 등록 QR(11-02 D4) — 의존성 없는 작은 라이브러리(qrcode-generator · MIT · 의존성 0)로 칸을 만들고, SVG 는 여기서 그린다
// (인라인 style · 스크립트 없음 — /setup 화면의 CSP 가 막지 않게). 오류 정정 M · 크기는 내용에 맞게(자동).
import qrcode from 'qrcode-generator';

/** 내용 → SVG 글(정사각형 · 흰 바탕 · 여백 4칸) */
export function qrSvg(text: string, cell = 5): string {
  const q = qrcode(0, 'M');
  q.addData(text, 'Byte');
  q.make();
  const n = q.getModuleCount();
  const margin = 4;
  const size = (n + margin * 2) * cell;
  let d = '';
  for (let r = 0; r < n; r++)
    for (let c = 0; c < n; c++) if (q.isDark(r, c)) d += `M${(c + margin) * cell},${(r + margin) * cell}h${cell}v${cell}h-${cell}z`;
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" role="img" aria-label="TOTP 등록 QR">` +
    `<rect width="${size}" height="${size}" fill="#fff"/><path d="${d}" fill="#000"/></svg>`
  );
}
