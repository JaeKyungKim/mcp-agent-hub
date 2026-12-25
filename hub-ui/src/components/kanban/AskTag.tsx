// What a card in review asks for — "approve" or "drop" — wherever such a card shows: its tile, its panel, a card found by its number.
// It is seen before the card is opened, so nobody presses Approve on a card that asks to be dropped.
import { t } from '../../i18n';
import { approveTag, dropTag } from './kanbanStyle';
import { askOf, type CardSummary } from './kanbanView';

export function AskTag({ card }: { card: Pick<CardSummary, 'lane' | 'dropFrom'> }) {
  const ask = askOf(card);
  return ask && <span className={`flex-none ${ask === 'drop' ? dropTag : approveTag}`}>{t().kanban.card.ask[ask]}</span>;
}
