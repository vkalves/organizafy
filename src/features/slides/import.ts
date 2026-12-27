import { z } from 'zod';
import { MIND_ICONS } from '../mindmap/BrandIcons';
import { parseOutline } from './outline';
import { THEMES } from './theme';
import { BOARD_ID, safeMediaUrl, type SlideData, type SlideNode } from './types';

export const MAX_SLIDE_FILE_BYTES = 10 * 1024 * 1024;
const number = z.number().finite();
const size = number.min(1).max(20000);
const color = z.string().regex(/^(#[0-9a-f]{3,4}|#[0-9a-f]{6}|#[0-9a-f]{8}|transparent)$/i, 'Use uma cor hexadecimal, como #ffffff.');
const media = z.string().max(MAX_SLIDE_FILE_BYTES).refine(value => {
  if (/^data:image\/(png|jpeg|webp|gif|avif);base64,[a-z0-9+/=\r\n]+$/i.test(value)) return true;
  try { const url = new URL(value); return ['https:', 'http:'].includes(url.protocol) && !url.username && !url.password; } catch { return false; }
}, 'Use um link http/https ou uma imagem incorporada PNG, JPEG, WebP, GIF ou AVIF.');
const role = z.enum(['title', 'text', 'muted', 'accent', 'surface']);
const item = z.object({
  kind: z.enum(['text', 'image', 'video', 'drawing', 'logo', 'shape']),
  page: z.string().min(1).max(150).optional(),
  text: z.string().max(50000).optional(),
  name: z.string().max(200).optional(),
  src: media.optional(),
  icon: z.string().refine(value => MIND_ICONS.some(icon => icon.id === value && value !== 'none'), 'Logo desconhecido.').optional(),
  color: color.default('#ffffff'),
  background: color.default('transparent'),
  fontSize: number.min(12).max(160).default(36),
  colorRole: role.optional(),
  backgroundRole: role.optional(),
  font: z.enum(['sans', 'display', 'serif', 'mono']).optional(),
  bold: z.boolean().optional(),
  italic: z.boolean().optional(),
  underline: z.boolean().optional(),
  align: z.enum(['left', 'center', 'right']).optional(),
  valign: z.enum(['top', 'middle', 'bottom']).optional(),
  list: z.enum(['bullet', 'number']).optional(),
  lineHeight: number.min(.8).max(3).optional(),
  padding: number.min(0).max(400).optional(),
  shape: z.enum(['rect', 'ellipse', 'triangle', 'diamond', 'star', 'line', 'arrow']).optional(),
  radius: number.min(0).max(2000).optional(),
  opacity: number.min(0).max(1).optional(),
  rotation: number.min(-360).max(360).optional(),
  fit: z.enum(['contain', 'cover']).optional(),
  placeholder: z.boolean().optional(),
  href: z.string().max(2000).refine(value => !!safeMediaUrl(value), 'Use um link http ou https.').optional(),
  locked: z.boolean().optional(),
  naturalWidth: size.optional(),
  naturalHeight: size.optional(),
  path: z.string().max(100000).regex(/^[MmLlHhVvCcSsQqTtAaZzEe0-9+.,\s-]+$/).optional(),
  strokeWidth: number.min(0).max(100).optional(),
  viewWidth: size.optional(),
  viewHeight: size.optional(),
}).superRefine((data, ctx) => {
  const required = data.kind === 'text' ? ['text'] : data.kind === 'logo' ? ['icon'] : data.kind === 'drawing' ? ['path', 'viewWidth', 'viewHeight', 'strokeWidth'] : data.kind === 'shape' ? ['shape'] : data.kind === 'image' && data.placeholder ? [] : ['src'];
  for (const key of required) if (data[key as keyof typeof data] === undefined) ctx.addIssue({ code: z.ZodIssueCode.custom, path: [key], message: `Falta ${key} no elemento ${data.kind}.` });
  if (data.kind === 'video' && data.src?.startsWith('data:')) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['src'], message: 'Vídeos precisam de um link http/https direto.' });
});
const node = z.object({
  id: z.string().min(1).max(150).optional(),
  type: z.literal('slide').default('slide'),
  position: z.object({ x: number.min(-100000).max(100000), y: number.min(-100000).max(100000) }),
  style: z.object({ width: size, height: size }),
  zIndex: number.int().min(-10000).max(10000).optional(),
  data: item,
});
const schema = z.object({
  title: z.string().trim().min(1).max(140).default('Apresentação importada'),
  data: z.object({
    kind: z.literal('slides'),
    version: z.literal(1),
    background: color.optional(),
    showGrid: z.boolean().optional(),
    theme: z.string().refine(value => THEMES.some(theme => theme.id === value), 'Tema desconhecido.').optional(),
    transition: z.enum(['fade', 'slide', 'none']).optional(),
    showNumbers: z.boolean().optional(),
    pages: z.array(z.object({
      id: z.string().min(1).max(150),
      name: z.string().max(200).optional(),
      free: z.boolean().optional(),
      width: number.min(200).max(20000).default(1280),
      height: number.min(200).max(20000).default(720),
      background: color.optional(),
      notes: z.string().max(20000).optional(),
    })).min(1).max(300).optional(),
    viewport: z.object({ x: number.min(-1000000).max(1000000), y: number.min(-1000000).max(1000000), zoom: number.min(.05).max(5) }).default({ x: 80, y: 80, zoom: 1 }),
    nodes: z.array(node).max(2000),
  }).superRefine((data, ctx) => {
    if (!data.nodes.length && !data.pages?.length) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['nodes'], message: 'O arquivo não tem slides nem elementos.' });
    if (!data.pages && data.nodes.length > 500) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['nodes'], message: 'O limite é de 500 elementos por painel.' });
  }),
});

export function parseSlideFile(text: string): { title: string; data: SlideData } {
  if (new TextEncoder().encode(text).length > MAX_SLIDE_FILE_BYTES) throw new Error('O arquivo deve ter no máximo 10 MB.');
  let input: unknown;
  try { input = JSON.parse(text.replace(/^\uFEFF/, '')); } catch { throw new Error('O arquivo não contém um JSON válido. Peça um arquivo no formato do Organizafy.'); }
  const result = schema.safeParse(input);
  if (!result.success) {
    const issue = result.error.issues[0];
    throw new Error(`Arquivo incompatível em ${issue.path.join('.') || 'apresentação'}. ${issue.message}`);
  }
  // Only explicitly supported fields survive validation. Never import storage ownership,
  // React Flow parent links, hidden state, arbitrary CSS or remote record IDs.
  const { pages: imported, nodes: items, ...settings } = result.data.data;
  const ids = new Map<string, string>();
  // The free panel keeps its fixed id, and only the first one can be free.
  const pages = imported?.map((page, index) => {
    const free = !!page.free && !imported.slice(0, index).some(p => p.free);
    const id = free ? BOARD_ID : crypto.randomUUID();
    if (!ids.has(page.id)) ids.set(page.id, id);
    return { ...page, id, free: free || undefined };
  });
  const nodes = items.map(node => {
    const id = pages && (ids.get(node.data.page ?? BOARD_ID) ?? pages[0].id);
    return { ...node, id: crypto.randomUUID(), data: { ...node.data, page: id === BOARD_ID ? undefined : id } };
  });
  return { title: result.data.title, data: { ...settings, ...(pages && { pages }), nodes } as SlideData };
}

/** Elements copied from any presentation. The clipboard is outside data, so it is validated too. */
export function parseCopiedNodes(text: string): SlideNode[] {
  try { return z.array(node).max(500).parse(JSON.parse(text)).map(n => ({ ...n, id: crypto.randomUUID() })) as SlideNode[]; } catch { return []; }
}

export async function readSlideFile(file: File) {
  const name = file.name.toLowerCase();
  const outline = /\.(md|markdown|txt)$/.test(name);
  if (!outline && !name.endsWith('.json')) throw new Error('Selecione um arquivo .json do Organizafy ou um texto .md ou .txt.');
  if (file.size > MAX_SLIDE_FILE_BYTES) throw new Error('O arquivo deve ter no máximo 10 MB.');
  const text = await file.text();
  return outline ? parseOutline(text) : parseSlideFile(text);
}
