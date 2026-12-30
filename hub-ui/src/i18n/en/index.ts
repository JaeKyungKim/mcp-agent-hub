// 영어 사전 — 에이전트 초안(다국어 기획 #2374 D7 · 대시보드 영어는 소유자 검수 없이 들어간다 → 용어는 한 표로 맞춘다).
// 꼴 = 한국어 사전(../ko · 키의 정본)과 같다 — Dict 로 타입을 맞춘다. 처음 화면 묶음에 넣지 않는다(고를 때만 따로 받는다 · ../langs.ts).
import type { Dict } from '..';
import { nav } from './nav';
import { app } from './app';
import { frame } from './frame';
import { auth } from './auth';
import { main } from './main';
import { machines } from './machines';
import { devices } from './devices';
import { reports } from './reports';
import { guides } from './guides';
import { tech } from './tech';
import { files } from './files';
import { explorer } from './explorer';
import { search } from './search';
import { tools } from './tools';
import { admin } from './admin';
import { kanban } from './kanban';
import { scenarios } from './scenarios';
import { start } from './start';
import { news } from './news';

export const en: Dict = {
  nav,
  app,
  frame,
  auth,
  main,
  machines,
  devices,
  reports,
  guides,
  tech,
  files,
  explorer,
  search,
  tools,
  admin,
  kanban,
  scenarios,
  start,
  news,
};
