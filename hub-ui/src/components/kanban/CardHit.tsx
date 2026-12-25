// Kanban tab — the card found by its number, as one line: what it is, the lane it is in, and its workspace and board. The line is
// the link to the card on its board. Pure (tests draw it); the asking is useCardLookup.ts.
import { t } from '../../i18n';
import { FRAME_FOCUS } from '../../frame/frameStyle';
import { dropTag, personTag, tag } from './kanbanStyle';
import { boardName, cardNo, hashForPlace, isProposal, laneName, type CardLookup } from './kanbanView';

export function CardHit({ look, away }: { look: CardLookup; /** the search was on a board the card is not on */ away?: boolean }) {
  const L = t().kanban.find;
  const no = cardNo(look.no);
  if (look.state !== 'found')
    return (
      <p role="status" data-lookup={look.state} className={`text-[15px] ${look.state === 'failed' ? 'text-red-400' : 'text-frame-muted'}`}>
        {look.state === 'asking' ? L.asking(no) : look.state === 'none' ? L.none(no) : L.failed}
      </p>
    );
  const { card, board, workspace } = look.place;
  const where = board ? `${workspace} › ${boardName(board)}` : workspace;
  const href = hashForPlace(look.place);
  const waits = card.lane === 'review' || card.stalled;
  const line = (
    <>
      <span className="font-semibold text-frame-secondary tabular-nums">{no}</span>
      <span className="min-w-0 flex-[1_1_16rem]">
        <span className={`block text-base leading-6 font-semibold break-keep wrap-anywhere ${card.lane === 'dropped' ? 'text-frame-muted' : 'text-frame-strong'}`}>{card.title}</span>
        <span className="block text-sm leading-[22px] text-frame-secondary wrap-anywhere">
          {where}
          {board?.archived && <span className={`${tag} ml-2 inline-block`}>{t().kanban.boards.archived}</span>}
        </span>
      </span>
      <span className={card.lane === 'review' ? personTag : tag}>{laneName(card.lane)}</span>
      {isProposal(card) && <span className={dropTag}>{t().kanban.card.dropProposal}</span>}
      {card.stalled && <span className={personTag}>{t().kanban.card.stalled}</span>}
    </>
  );
  const box = `group flex flex-wrap items-center gap-x-4 gap-y-1.5 rounded-md border bg-frame-surface px-4 py-3 ${waits ? 'border-notice-line' : 'border-control-line'}`;
  return (
    <section aria-label={L.label}>
      <p role="status" className="mb-2 text-sm text-frame-muted">
        {away ? L.away : L.found}
      </p>
      {href ? (
        <a href={href} data-found={card.id} aria-label={L.open(no, card.title, where)} className={`${box} hover:bg-frame-raised hover:border-frame-muted ${FRAME_FOCUS}`}>
          {line}
        </a>
      ) : (
        <div data-found={card.id} className={box}>
          {line}
        </div>
      )}
    </section>
  );
}
