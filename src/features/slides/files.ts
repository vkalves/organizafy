import type { SlideData, SlideRow } from './types';

/**
 * Files that can be deleted together with a presentation. A duplicated presentation points to the
 * files of the original, so anything another presentation still shows must stay. Uploaded names
 * start with a random id, which makes a plain text search safe.
 */
export function disposableFiles(row: SlideRow, others: { id: string; data: SlideData }[], userId: string, listed: string[]) {
  const root = `${userId}/slides/`;
  const alive = new Set(others.map(other => other.id));
  const inUse = JSON.stringify(others.map(other => other.data));
  // Files of an original that was deleted earlier are cleaned up with their last copy.
  const orphans = row.data.nodes.flatMap(node => {
    const path = node.data.storagePath;
    return path?.startsWith(root) && !alive.has(path.slice(root.length).split('/')[0]) ? [path] : [];
  });
  return [...new Set([...listed.map(name => `${root}${row.id}/${name}`), ...orphans])].filter(path => !inUse.includes(path.split('/').pop()!));
}
