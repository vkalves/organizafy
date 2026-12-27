import { expect, it } from 'vitest';
import { disposableFiles } from './files';
import { emptySlides, type SlideRow } from './types';

const deck = (id: string, ...paths: string[]): SlideRow => ({ id, title: id, updated_at: '', data: { ...emptySlides(), nodes: paths.map((storagePath, i) => ({ id: `${i}`, type: 'slide', position: { x: 0, y: 0 }, data: { kind: 'image', src: `https://files.example.com/${storagePath}`, storagePath, color: '#fff', background: 'transparent', fontSize: 24 } })) } });
it('deletes the files of a presentation, except the ones copied to another', () => {
  const one = deck('one', 'me/slides/one/1-a.png', 'me/slides/one/2-b.png');
  expect(disposableFiles(one, [], 'me', ['1-a.png', '2-b.png', '3-removed.png'])).toHaveLength(3);
  expect(disposableFiles(one, [deck('two', 'me/slides/one/2-b.png')], 'me', ['1-a.png', '2-b.png'])).toEqual(['me/slides/one/1-a.png']);
});
