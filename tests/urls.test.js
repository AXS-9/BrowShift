import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  classifyUrl,
  isBlankUrl,
  isInternalUrlCompatible,
  normalizeUrl,
  parseTabIndices,
} from '../src/urls.js';

describe('urls utilities', () => {
  it('detects blank and new-tab URLs across Chrome, Safari, and Firefox', () => {
    for (const url of [
      '',
      '   ',
      null,
      undefined,
      'about:blank',
      'about:newtab',
      'chrome://newtab/',
      'chrome://new-tab-page',
      'favorites://',
      'missing value',
    ]) {
      assert.equal(isBlankUrl(url), true, `Expected blank: ${String(url)}`);
    }
    assert.equal(isBlankUrl('https://example.com'), false);
    assert.equal(isBlankUrl('chrome://settings'), false);
  });

  it('classifies http, internal, special, and invalid URLs', () => {
    assert.equal(classifyUrl('https://Example.COM/').kind, 'http');
    assert.equal(classifyUrl('chrome://settings').kind, 'internal');
    assert.equal(classifyUrl('about:config').kind, 'internal');
    assert.equal(classifyUrl('file:///Users/me/doc.pdf').kind, 'special');
    assert.equal(classifyUrl('not-a-url').kind, 'invalid');
    assert.equal(classifyUrl('').kind, 'blank');
  });

  it('normalizes URLs for reliable duplicate detection', () => {
    assert.equal(normalizeUrl('HTTPS://EXAMPLE.COM/'), 'https://example.com');
    assert.equal(normalizeUrl('https://example.com:443/'), 'https://example.com');
    assert.equal(normalizeUrl('http://example.com:80/docs?a=1#'), 'http://example.com/docs?a=1');
  });

  it('parses tab index expressions with singles and ranges', () => {
    assert.deepEqual(parseTabIndices('1,3,5'), [1, 3, 5]);
    assert.deepEqual(parseTabIndices('2-4, 1, 3'), [1, 2, 3, 4]);
    assert.deepEqual(parseTabIndices('5-3'), [3, 4, 5]);
    assert.deepEqual(parseTabIndices([4, 2, 2, 1]), [1, 2, 4]);
    assert.throws(() => parseTabIndices('abc'));
  });

  it('checks cross-browser internal URL compatibility', () => {
    assert.equal(isInternalUrlCompatible('chrome://settings', 'chrome', 'safari'), false);
    assert.equal(isInternalUrlCompatible('chrome://settings', 'chrome', 'chrome'), true);
    assert.equal(isInternalUrlCompatible('about:blank', 'firefox', 'safari'), true);
    assert.equal(isInternalUrlCompatible('https://example.com', 'chrome', 'firefox'), true);
  });
});
