import { describe, expect, it } from 'vitest';
import { parseCopiedNodes, parseSlideFile } from '../import';
import { createFromTemplate } from '../layouts';
import { nodesOn, pagesOf } from '../types';
import { toSlideFile } from './json';
import { buildPptx, officeColor } from './pptx';
import { exportPages, fileName } from './shared';

describe('exporting a presentation', () => {
  it('imports its own file back with the same slides, order and settings', () => {
    const data = { ...createFromTemplate('report', '4:3', 'coral'), showNumbers: true, transition: 'slide' as const };
    data.pages![1].notes = 'lembrar do gráfico';
    const back = parseSlideFile(toSlideFile('Relatório', data));
    expect(back.title).toBe('Relatório');
    expect(back.data).toMatchObject({ theme: data.theme, showNumbers: true, transition: 'slide' });
    expect(back.data.pages!.map(p => [p.width, p.height, p.notes])).toEqual(data.pages!.map(p => [p.width, p.height, p.notes]));
    back.data.pages!.forEach((page, i) => expect(nodesOn(back.data.nodes, page.id).map(n => [n.data.text, n.position])).toEqual(nodesOn(data.nodes, data.pages![i].id).map(n => [n.data.text, n.position])));
    // New ids keep an imported copy independent from the original.
    expect(back.data.pages!.some(p => data.pages!.some(q => q.id === p.id))).toBe(false);
  });
  it('leaves account storage paths out of the file', () => {
    const data = createFromTemplate('blank', '16:9', 'prata');
    data.nodes[0].data.storagePath = 'user/slides/private.png';
    expect(toSlideFile('x', data)).not.toContain('private.png');
  });
  it('builds one PowerPoint slide for each slide, skipping an empty panel', async () => {
    const data = createFromTemplate('blank', '16:9', 'prata');
    data.pages!.push({ id: 'board', free: true, width: 1280, height: 720 });
    const { pptx, missing } = await buildPptx('Teste', data);
    expect((pptx as unknown as { slides: unknown[] }).slides).toHaveLength(data.pages!.length - 1);
    expect(missing).toBe(0);
    expect(exportPages(data)).toHaveLength(pagesOf(data).length - 1);
  });
  it('converts colors and file names to what other programs accept', () => {
    expect(officeColor('#fff')).toEqual({ color: 'FFFFFF', alpha: 1 });
    expect(officeColor('#11223380')!.alpha).toBeCloseTo(.5, 1);
    expect(officeColor('transparent')).toBeNull();
    expect(fileName('Reunião: vendas / março!')).toBe('reuniao-vendas-marco');
    expect(fileName('???')).toBe('apresentacao');
  });
});

describe('pasting elements', () => {
  it('validates the clipboard and gives new ids', () => {
    const good = { id: 'same', position: { x: 1, y: 2 }, style: { width: 100, height: 50 }, data: { kind: 'text', text: 'Oi' } };
    const [pasted] = parseCopiedNodes(JSON.stringify([good]));
    expect(pasted.data.text).toBe('Oi');
    expect(pasted.id).not.toBe('same');
    expect(parseCopiedNodes('isto não é um slide')).toEqual([]);
    expect(parseCopiedNodes(JSON.stringify([{ ...good, data: { kind: 'image', src: 'javascript:alert(1)' } }]))).toEqual([]);
  });
});
