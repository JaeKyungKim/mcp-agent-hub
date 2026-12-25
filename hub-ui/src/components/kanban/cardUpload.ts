// A person's images for a kanban card: from the file picker or pasted (a copied screen). One request per image, one after another —
// the server re-encodes each and adds it to the card (POST /workspaces/:ws/kanban/cards/:id/images).
import axios from 'axios';
import { t } from '../../i18n';
import { API } from './kanbanStyle';
import { serverMessage, type CardView } from './kanbanView';

/**
 * The image files of a paste. A copy from an office program carries its text and a picture of it: pasted into a text box it is the
 * text that is meant, so there the paste is left alone.
 */
export function filesIn(data: Pick<DataTransfer, 'files' | 'getData'> | null, into: EventTarget | null): File[] {
  if (!data) return [];
  const box = (into as Element | null)?.tagName;
  if ((box === 'TEXTAREA' || box === 'INPUT') && data.getData('text/plain')) return [];
  return [...data.files].filter((f) => f.type.startsWith('image/'));
}

/** Sends them all; an image that fails does not stop the rest. `card` = the card after the last one that went in. */
export async function uploadImages(
  workspace: string,
  id: number,
  files: readonly File[],
  onEach?: (n: number) => void,
): Promise<{ card: CardView | null; failed: string[] }> {
  let card: CardView | null = null;
  const failed: string[] = [];
  for (const [n, f] of files.entries()) {
    onEach?.(n + 1);
    try {
      const r = await axios.post<{ card: CardView }>(`${API}/workspaces/${encodeURIComponent(workspace)}/kanban/cards/${id}/images`, f, {
        headers: { 'Content-Type': f.type },
      });
      card = r.data.card;
    } catch (e) {
      failed.push(t().kanban.images.failed(f.name, serverMessage(e, t().kanban.panel.sendFail)));
    }
  }
  return { card, failed };
}
