// 한국어 사전 — 키의 정본(다른 언어는 같은 키를 다 가져야 tsc 가 통과한다 · ../index.ts Dict).
// 영역마다 파일 하나 — 화면 글은 바이트 그대로 옮겼다(1단계 · 지금 사용자에겐 아무것도 안 바뀐다).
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

export const ko = {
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
