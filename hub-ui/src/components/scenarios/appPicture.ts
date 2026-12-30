// A picture of an app as it stands on the page. A browser draws page elements into a picture only by way of an SVG: a copy of the elements goes
// into one, that is drawn onto a canvas, and the canvas is read. Not every browser allows the last step (Safari) — then there is no picture.
import { TOKENS } from './appStyle';
import { svgAddress } from './capture';

/** Canvas points for one point of the page */
const SCALE = 1.5;

/** What a copy of an element does not bring along: typed text, how far a box was scrolled, the colours and the font of the hub */
function bringAlong(from: HTMLElement, to: HTMLElement): void {
  const look = getComputedStyle(document.documentElement);
  for (const name of [...TOKENS, '--font-sans']) to.style.setProperty(name, look.getPropertyValue(name));
  const [a, b] = [from, to].map((el) => [el, ...el.querySelectorAll<HTMLElement>('*')]);
  a.forEach((el, i) => {
    const copy = b[i];
    copy.removeAttribute('data-aim');
    if (el instanceof HTMLInputElement) copy.setAttribute('value', el.value);
    // a pin that is on its way stands in the picture where it was seen
    if (el.classList.contains('pin')) {
      const { left, top } = getComputedStyle(el);
      Object.assign(copy.style, { left, top });
    }
    if (el.scrollTop || el.scrollLeft || el.scrollHeight > el.clientHeight || el.scrollWidth > el.clientWidth) {
      if (/auto|scroll/.test(getComputedStyle(el).overflow)) copy.style.overflow = 'hidden';
      if (el.scrollTop || el.scrollLeft) for (const kid of copy.children) if (kid instanceof HTMLElement) kid.style.transform = `translate(${-el.scrollLeft}px, ${-el.scrollTop}px)`;
    }
  });
  // where the demo is about to press is no part of the app
  for (const mark of to.querySelectorAll('[data-spot]')) mark.remove();
}

/** Inside an SVG nothing is fetched: a picture brings its points along. One that has not come yet is left out. */
function bringPictures(from: HTMLElement, to: HTMLElement): void {
  const [a, b] = [from, to].map((el) => [...el.querySelectorAll('img')]);
  a.forEach((img, i) => {
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(img.offsetWidth * SCALE);
    canvas.height = Math.round(img.offsetHeight * SCALE);
    b[i].removeAttribute('src');
    if (!img.naturalWidth || !canvas.width || !canvas.height) return;
    canvas.getContext('2d')?.drawImage(img, 0, 0, canvas.width, canvas.height);
    b[i].src = canvas.toDataURL('image/png');
  });
}

/** A PNG ("data:" address) of the app element inside its shadow tree, or null. The copy is taken at once; what happens after the call is not in it. */
export async function appPicture(app: HTMLElement): Promise<string | null> {
  try {
    const { offsetWidth: width, offsetHeight: height } = app;
    const copy = app.cloneNode(true) as HTMLElement;
    bringAlong(app, copy);
    bringPictures(app, copy);
    copy.style.width = `${width}px`;
    copy.style.height = `${height}px`;
    const picture = new Image();
    picture.src = svgAddress(new XMLSerializer().serializeToString(copy), width, height, SCALE);
    await picture.decode();
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(width * SCALE);
    canvas.height = Math.round(height * SCALE);
    canvas.getContext('2d')?.drawImage(picture, 0, 0);
    return canvas.toDataURL('image/png');
  } catch {
    return null;
  }
}
