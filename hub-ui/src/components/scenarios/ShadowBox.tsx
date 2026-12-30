// A place of its own for the page elements of an app: a shadow tree. The dashboard's styles do not reach in and the app's do not reach out; only
// the hub's colour and font tokens (custom properties) come through. Nothing inside can be drawn outside the box (`contain`).
import { useCallback, useState, type CSSProperties, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

export function ShadowBox({ children, style, picture }: { children: ReactNode; style?: CSSProperties; /** only to look at: neither the keyboard nor a screen reader goes in */ picture?: boolean }) {
  const [root, setRoot] = useState<ShadowRoot | null>(null);
  const host = useCallback((el: HTMLDivElement | null) => {
    if (el) setRoot(el.shadowRoot ?? el.attachShadow({ mode: 'open' }));
  }, []);
  return (
    <div ref={host} data-app="" inert={picture} aria-hidden={picture || undefined} style={{ all: 'initial', display: 'block', contain: 'layout paint', ...style }}>
      {root && createPortal(children, root)}
    </div>
  );
}
