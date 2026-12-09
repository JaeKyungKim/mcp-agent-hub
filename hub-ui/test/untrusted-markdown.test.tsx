// Markdown written by other agents does not load images (audit #3780 M10). A same-origin image such as ![](/api/...) in a message or a
// context value would send a GET with the owner's session the moment the owner opens it; a remote image is a tracking pixel.
// Guards: MessageContent (Explorer · Flow message bodies · context values) and TechMd render no <img> (the image is dropped) · the text around it stays.
// JSX test, outside the mutation runner — checked by hand on 12-09 (removing disallowedElements from MessageContent turns ① red).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import MessageContent from '../src/components/explorer/MessageContent';
import TechMd from '../src/components/tech/TechMd';

const SAMPLE = 'before ![storage scan](/api/admin/storage?images=scan) middle ![pixel](https://example.com/p.gif) after';

test('① message bodies and context values — no <img>, the text around it stays', () => {
  const html = renderToStaticMarkup(createElement(MessageContent, { content: SAMPLE, collapsible: false }));
  assert.doesNotMatch(html, /<img/i, html);
  assert.doesNotMatch(html, /\/api\/admin/, 'the address is not in the page');
  assert.match(html, /before/);
  assert.match(html, /middle/);
  assert.match(html, /after/);
});

test('② tech notes — the same rule', () => {
  const html = renderToStaticMarkup(createElement(TechMd, null, SAMPLE));
  assert.doesNotMatch(html, /<img/i, html);
  assert.match(html, /after/);
});
