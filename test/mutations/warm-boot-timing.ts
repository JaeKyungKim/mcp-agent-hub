// 예행 기동의 기동 시간 찍기(scripts/warm-boot.sh) — 포트가 열리기 전에는 curl 을 부르지 않는다(10-22 · 닫힌 포트 curl 한 번 약 1.1초가
// 기동 시간을 부풀렸다) · 열린 뒤엔 곧 알아챈다. 10-28: 시험 ⑥ 의 판정을 "찍힌 ms 전체"에서 "포트가 열린 뒤 알아채기까지"로 바꿨다
// (전체로 재면 가짜 허브의 node 기동까지 들어가 시험 부하에 흔들렸다) — 그래도 두 결함을 잡는지 본다.
// 돌리기 = npm run mutate -- warm-boot-timing
import type { MutationBundle } from './types';

const SIX = /^⑥ 포트가 열리기 전에는 curl/;

export default {
  about: '예행 기동 시간 찍기 — 포트가 열리기 전 curl 없음 · 열린 뒤 곧 알아챔',
  tests: ['test/warm-boot.test.ts'],
  mutations: [
    {
      id: 'T1',
      name: '포트가 열렸는지 안 보고 curl(닫힌 포트 curl 이 기동 시간을 부풀림)',
      edits: [
        {
          file: 'scripts/warm-boot.sh',
          from: '  if listening "$API_PORT"; then\n',
          to: '  if true; then\n',
        },
      ],
      expect: [SIX],
    },
    {
      id: 'T2',
      name: '포트가 열린 뒤에도 2초 늦게 묻는다(알아채기 지연)',
      edits: [
        {
          file: 'scripts/warm-boot.sh',
          from: '  if listening "$API_PORT"; then\n',
          to: '  if listening "$API_PORT"; then\n    sleep 2\n',
        },
      ],
      expect: [SIX],
    },
  ],
} satisfies MutationBundle;
