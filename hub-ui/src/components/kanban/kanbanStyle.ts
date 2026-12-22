// Kanban tab — class strings shared by the board, the review panel and the board list (KanbanPage.tsx · Boards.tsx).
export const API = '/api';
export const btn =
  'inline-flex items-center justify-center gap-1 rounded px-2.5 py-1 text-xs whitespace-nowrap disabled:opacity-40 disabled:cursor-not-allowed focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-500';
export const btnLine = `${btn} border border-gray-600 bg-gray-800 text-gray-100 hover:bg-gray-700`;
export const btnHuman = `${btn} border border-amber-700 text-amber-100 hover:bg-amber-900/40`;
export const btnMain = `${btn} bg-blue-600 text-white hover:bg-blue-500`;
export const field =
  'w-full rounded border border-gray-700 bg-gray-950 px-2 py-1.5 text-xs text-gray-100 placeholder:text-gray-500 focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-500';
/** Lane colours of the board cards' lane bar — the same order as LANES */
export const LANE_BAR: Record<string, string> = {
  todo: 'bg-gray-500',
  doing: 'bg-blue-500',
  review: 'bg-amber-500',
  done: 'bg-green-500',
  dropped: 'bg-gray-700',
};
