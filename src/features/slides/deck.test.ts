import { describe, expect, it } from 'vitest';
import { disposableFiles } from './files';
import { alignToBox, distributeNodes } from './layout';
import { buildLayout, createFromTemplate, fitFont, FORMATS, LAYOUTS, TEMPLATES } from './layouts';
import { boardToSlide, copyNodes, duplicatePage, insertPage, movePage, removePage } from './pages';
import { snapBox } from './snap';
import { applyTheme, isLight, themeOf, THEMES } from './theme';
import { BOARD_ID, boardPage, emptySlides, nodesOn, nodeSize, pagesOf, type SlideNode, type SlidePage } from './types';

const page = (id: string, extra: Partial<SlidePage> = {}): SlidePage => ({ id, width: 1280, height: 720, ...extra });
const node = (id: string, on?: string, box = { x: 0, y: 0, width: 100, height: 50 }, data: Partial<SlideNode['data']> = {}): SlideNode => ({
  id, type: 'slide', position: { x: box.x, y: box.y }, style: { width: box.width, height: box.height },
  data: { kind: 'text', text: id, color: '#ffffff', background: 'transparent', page: on, ...data } as SlideNode['data'],
});
const deck = () => ({ pages: [page('a'), page('b'), page('c')], nodes: [node('1', 'a'), node('2', 'b'), node('3', 'b')] });

describe('slides of a presentation', () => {
  it('reads presentations saved before slides existed as one free panel', () => {
    const pages = pagesOf(emptySlides());
    expect(pages).toHaveLength(1);
    expect(pages[0]).toMatchObject({ id: BOARD_ID, free: true });
    expect(nodesOn([node('old')], pages[0].id)).toHaveLength(1);
  });
  it('inserts after the given slide, or at the end', () => {
    expect(insertPage(deck(), page('new'), [], 'a').pages.map(p => p.id)).toEqual(['a', 'new', 'b', 'c']);
    expect(insertPage(deck(), page('new'), [], 'missing').pages.map(p => p.id)).toEqual(['a', 'b', 'c', 'new']);
  });
  it('duplicates a slide with its own copy of every element', () => {
    const source = deck(), result = duplicatePage(source, 'b');
    expect(result.pages.map(p => p.id)).toEqual(['a', 'b', result.page!.id, 'c']);
    const copies = nodesOn(result.nodes, result.page!.id);
    expect(copies.map(n => n.data.text)).toEqual(['2', '3']);
    expect(new Set(result.nodes.map(n => n.id)).size).toBe(5);
    expect(nodesOn(result.nodes, 'b')).toEqual(nodesOn(source.nodes, 'b'));
  });
  it('removes a slide with its elements and never the last one', () => {
    const result = removePage(deck(), 'b');
    expect(result.pages.map(p => p.id)).toEqual(['a', 'c']);
    expect(result.nodes.map(n => n.id)).toEqual(['1']);
    const single = { pages: [page('a')], nodes: [node('1', 'a')] };
    expect(removePage(single, 'a')).toBe(single);
  });
  it('moves slides inside the limits of the list', () => {
    const { pages } = deck();
    expect(movePage(pages, 'a', 2).map(p => p.id)).toEqual(['b', 'c', 'a']);
    expect(movePage(pages, 'c', -5).map(p => p.id)).toEqual(['c', 'a', 'b']);
    expect(movePage(pages, 'b', 1)).toBe(pages);
  });
  it('pastes elements into the free panel without a slide id', () => {
    expect(copyNodes([node('1', 'a')], BOARD_ID, 20)[0]).toMatchObject({ position: { x: 20, y: 20 }, data: { page: undefined } });
  });
  it('turns the free panel into a slide that contains everything', () => {
    const nodes = [node('1', undefined, { x: -300, y: 900, width: 200, height: 100 }), node('2', undefined, { x: 1500, y: 40, width: 200, height: 100 })];
    const result = boardToSlide({ pages: [boardPage()], nodes });
    expect(result.pages).toEqual([result.page]);
    expect(result.page!.free).toBeUndefined();
    for (const n of nodesOn(result.nodes, result.page!.id)) {
      const size = nodeSize(n);
      expect(n.position.x).toBeGreaterThanOrEqual(0);
      expect(n.position.y).toBeGreaterThanOrEqual(0);
      expect(n.position.x + size.width).toBeLessThanOrEqual(result.page!.width);
      expect(n.position.y + size.height).toBeLessThanOrEqual(result.page!.height);
    }
  });
});

describe('layouts, templates and themes', () => {
  it('keeps every element of every layout inside the slide in all formats', () => {
    for (const format of FORMATS) for (const layout of LAYOUTS) for (const n of buildLayout(layout.id, { ...format, id: 'p' }, THEMES[0])) {
      const size = nodeSize(n), label = `${format.id} ${layout.id} ${n.data.kind}`;
      expect(n.data.page, label).toBe('p');
      expect(Math.min(n.position.x, n.position.y), label).toBeGreaterThanOrEqual(0);
      expect(n.position.x + size.width, label).toBeLessThanOrEqual(format.width + 1);
      expect(n.position.y + size.height, label).toBeLessThanOrEqual(format.height + 1);
    }
  });
  it('creates every template with elements that belong to its slides', () => {
    for (const template of TEMPLATES) {
      const data = createFromTemplate(template.id, '16:9', 'oceano');
      const ids = new Set(pagesOf(data).map(p => p.id));
      expect(data.nodes.every(n => ids.has(n.data.page ?? BOARD_ID)), template.id).toBe(true);
      if (template.id !== 'board') expect(data.pages!.length, template.id).toBe(template.slides.length);
    }
  });
  it('shrinks long text to fit its box', () => {
    const short = fitFont('Olá', 1000, 200, 80), long = fitFont('Uma frase bem mais longa '.repeat(12), 1000, 200, 80);
    expect(short).toBe(80);
    expect(long).toBeLessThan(short);
    expect(long).toBeGreaterThan(8);
  });
  it('changes theme colors without touching colors picked by hand', () => {
    const [from, to] = THEMES;
    const [themed, custom] = applyTheme([
      node('1', 'a', undefined, { color: from.title, colorRole: 'title', background: from.surface, backgroundRole: 'surface' }),
      node('2', 'a', undefined, { color: '#ff0000' }),
    ], to);
    expect(themed.data).toMatchObject({ color: to.title, background: to.surface, font: to.titleFont });
    expect(custom.data.color).toBe('#ff0000');
  });
  it('falls back to the default theme and tells light from dark backgrounds', () => {
    expect(themeOf('does-not-exist')).toBe(THEMES[0]);
    expect(isLight('#fff')).toBe(true);
    expect(isLight('#101f18')).toBe(false);
  });
});

describe('placing elements', () => {
  const slide = { x: 0, y: 0, width: 1280, height: 720 };
  it('snaps to the center of the slide and draws one guide for each axis', () => {
    const { delta, guides } = snapBox({ x: 593, y: 333, width: 100, height: 50 }, [slide], 6);
    expect(delta).toEqual({ x: -3, y: 2 });
    expect(guides.map(g => [g.axis, g.at])).toEqual([['x', 640], ['y', 360]]);
  });
  it('leaves the element alone when nothing is close', () => {
    expect(snapBox({ x: 300, y: 200, width: 100, height: 50 }, [slide], 6)).toEqual({ delta: { x: 0, y: 0 }, guides: [] });
  });
  it('aligns only the chosen elements with the slide', () => {
    const nodes = [node('1', 'a', { x: 10, y: 10, width: 100, height: 50 }), node('2', 'a', { x: 30, y: 30, width: 100, height: 50 })];
    const result = alignToBox(alignToBox(nodes, new Set(['1']), 'right', slide), new Set(['1']), 'middle', slide);
    expect(result[0].position).toEqual({ x: 1180, y: 335 });
    expect(result[1]).toBe(nodes[1]);
  });
  it('distributes with equal gaps and keeps the outer elements', () => {
    const nodes = [0, 120, 500].map((x, i) => node(String(i), 'a', { x, y: 0, width: 100, height: 50 }));
    expect(distributeNodes(nodes, new Set(['0', '1', '2']), 'x').map(n => n.position.x)).toEqual([0, 250, 500]);
  });
});

describe('files deleted together with a presentation', () => {
  const file = 'me/slides/original/abc-foto.png';
  const row = (id: string, storagePath?: string) => ({ id, title: id, updated_at: '', data: { ...emptySlides(), nodes: storagePath ? [node('i', undefined, undefined, { kind: 'image', storagePath, src: `https://x.test/?path=${storagePath}` })] : [] } });
  it('keeps a file that a duplicated presentation still shows', () => {
    expect(disposableFiles(row('original', file), [row('copy', file)], 'me', ['abc-foto.png', 'solta.png'])).toEqual(['me/slides/original/solta.png']);
  });
  it('removes the file together with the last copy', () => {
    expect(disposableFiles(row('copy', file), [], 'me', [])).toEqual([file]);
  });
  it('never touches files of another person or of a presentation that still exists', () => {
    expect(disposableFiles(row('copy', 'other/slides/x/abc.png'), [], 'me', [])).toEqual([]);
    expect(disposableFiles(row('copy', file), [row('original')], 'me', [])).toEqual([]);
  });
});
