// @ts-check
import { isBlankUrl } from '../urls.js';

/**
 * Normalize a raw tab object into a consistent TabItem.
 * @param {number} index - 1-based tab index.
 * @param {string | null | undefined} title
 * @param {string | null | undefined} url
 * @param {boolean} isActive
 * @returns {import('../types.js').TabItem}
 */
export function normalizeTab(index, title, url, isActive) {
  const rawUrl = url == null || url === 'missing value' ? '' : String(url);
  const rawTitle = title == null || title === 'missing value' ? '' : String(title);
  return {
    index,
    title: rawTitle,
    url: rawUrl,
    isActive: Boolean(isActive),
    isBlank: isBlankUrl(rawUrl),
  };
}

/**
 * Sort 1-based tab indices in descending unique order for safe deletion without index shifting.
 * @param {number[]} indices
 * @returns {number[]}
 */
export function sortIndicesDescending(indices) {
  return [...new Set(indices.filter((n) => Number.isInteger(n) && n >= 1))].sort((a, b) => b - a);
}
