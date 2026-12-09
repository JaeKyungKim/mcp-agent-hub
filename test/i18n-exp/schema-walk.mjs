// 툴 inputSchema(JSON Schema)의 description 자리를 경로로 훑는다 — extract.ts(원문 뽑기) · check.ts · en-preload.mjs(바꿔 내보내기)가 같이 쓴다.
// 경로 = 칸 이름 · 안쪽 칸 a.b · 배열 항목 a[] · 순서 항목 a[0] · 갈래 a|anyOf0 · 그 밖의 칸 a{} · 정의 a#$defs/x · 뿌리 자신 = '$'.
// ⛔ 순수 — 받은 객체를 읽기만 한다(바꾸는 쪽은 visit 이 node 를 받아 고친다).

/** @param {unknown} schema @param {(path: string, node: Record<string, unknown>) => void} visit @param {string} [path] */
export function walkDescriptions(schema, visit, path = '') {
  if (!schema || typeof schema !== 'object' || Array.isArray(schema)) return;
  const s = /** @type {Record<string, any>} */ (schema);
  if (typeof s.description === 'string') visit(path === '' ? '$' : path, s);
  if (s.properties && typeof s.properties === 'object')
    for (const [k, v] of Object.entries(s.properties)) walkDescriptions(v, visit, path ? `${path}.${k}` : k);
  if (Array.isArray(s.prefixItems)) s.prefixItems.forEach((v, i) => walkDescriptions(v, visit, `${path}[${i}]`));
  if (Array.isArray(s.items)) s.items.forEach((v, i) => walkDescriptions(v, visit, `${path}[${i}]`));
  else if (s.items) walkDescriptions(s.items, visit, `${path}[]`);
  for (const key of ['anyOf', 'oneOf', 'allOf'])
    if (Array.isArray(s[key])) s[key].forEach((v, i) => walkDescriptions(v, visit, `${path}|${key}${i}`));
  if (s.additionalProperties && typeof s.additionalProperties === 'object')
    walkDescriptions(s.additionalProperties, visit, `${path}{}`);
  for (const key of ['$defs', 'definitions'])
    if (s[key] && typeof s[key] === 'object')
      for (const [k, v] of Object.entries(s[key])) walkDescriptions(v, visit, `${path}#${key}/${k}`);
}

/** 서버 안내문의 주소 자리 — 원문(그 세션의 안내문)에서 REST 바탕과 CA 인자를 읽는다. 못 읽으면 null. */
export function instructionSlots(original) {
  const m = /GET (https?:\/\/[^\s/]+)\/agents\//.exec(original);
  if (!m) return null;
  const ca = /curl -fsS (--cacert \S+ )/.exec(original);
  return { rest: m[1], cacert: ca ? ca[1] : '' };
}

/** 안내문 틀(`{rest}` · `{cacert}`)을 그 세션 값으로 채운다. */
export function fillInstructions(template, slots) {
  return template.replaceAll('{cacert}', slots.cacert).replaceAll('{rest}', slots.rest);
}
