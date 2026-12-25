import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { findReplaceableBlankTabs, isBlankOnlyWindow, selectWindow } from '../src/engine/window-selector.js';
import { WindowNotFoundError } from '../src/errors.js';

const sampleWindows = [
  {
    id: '101',
    index: 1,
    title: 'Work Docs',
    activeTabIndex: 1,
    tabs: [{ index: 1, title: 'Design Spec', url: 'https://docs.example.com/spec', isActive: true }],
  },
  {
    id: '202',
    index: 2,
    title: 'Research',
    activeTabIndex: 2,
    tabs: [
      { index: 1, title: 'MDN', url: 'https://developer.mozilla.org', isActive: false },
      { index: 2, title: 'New Tab', url: 'about:newtab', isActive: true, isBlank: true },
    ],
  },
];

describe('window-selector', () => {
  it('selects frontmost window when selector is omitted', () => {
    assert.equal(selectWindow(sampleWindows, undefined, 'Chrome').id, '101');
  });

  it('selects by exact ID, 1-based index, title substring, or tab URL', () => {
    assert.equal(selectWindow(sampleWindows, '202', 'Chrome').id, '202');
    assert.equal(selectWindow(sampleWindows, 2, 'Chrome').id, '202');
    assert.equal(selectWindow(sampleWindows, 'research', 'Chrome').id, '202');
    assert.equal(selectWindow(sampleWindows, 'mozilla.org', 'Chrome').id, '202');
  });

  it('throws WindowNotFoundError when no window matches', () => {
    assert.throws(() => selectWindow(sampleWindows, 'nope', 'Chrome'), WindowNotFoundError);
    assert.throws(() => selectWindow([], 1, 'Chrome'), WindowNotFoundError);
  });

  it('identifies blank-only windows and trailing blank tabs', () => {
    const blankWin = {
      id: '300',
      index: 1,
      title: 'Start Page',
      activeTabIndex: 1,
      tabs: [{ index: 1, title: 'Start Page', url: 'favorites://', isActive: true }],
    };
    assert.equal(isBlankOnlyWindow(blankWin), true);
    assert.equal(findReplaceableBlankTabs(blankWin).length, 1);

    assert.equal(isBlankOnlyWindow(sampleWindows[1]), false);
    assert.deepEqual(
      findReplaceableBlankTabs(sampleWindows[1]).map((t) => t.index),
      [2]
    );
    assert.deepEqual(findReplaceableBlankTabs(sampleWindows[0]), []);
  });
});
