import type { ColorRole, FontKey, SlideData, SlideItem, SlideNode, SlidePage } from './types';

export type SlideTheme = Record<ColorRole, string> & { id: string; label: string; background: string; titleFont: FontKey };

export const THEMES: SlideTheme[] = [
  { id: 'prata', label: 'Prata', background: '#0c0c11', surface: '#1a1a22', title: '#f3f5fa', text: '#dfe3ee', muted: '#9aa1b5', accent: '#c8cedd', titleFont: 'display' },
  { id: 'claro', label: 'Claro', background: '#ffffff', surface: '#eef1f7', title: '#10131a', text: '#2b3140', muted: '#5f687b', accent: '#2454e6', titleFont: 'display' },
  { id: 'papel', label: 'Papel', background: '#f6f3ec', surface: '#e9e3d6', title: '#1d1b17', text: '#38342c', muted: '#6d6758', accent: '#a8431f', titleFont: 'serif' },
  { id: 'oceano', label: 'Oceano', background: '#071a2b', surface: '#0f2d47', title: '#eef7ff', text: '#d3e4f3', muted: '#8fb0cb', accent: '#41cbdc', titleFont: 'display' },
  { id: 'floresta', label: 'Floresta', background: '#0f1f17', surface: '#1a3427', title: '#f1f7ef', text: '#d8e6da', muted: '#98b7a3', accent: '#d3e25c', titleFont: 'serif' },
  { id: 'coral', label: 'Coral', background: '#fff2ec', surface: '#ffdccf', title: '#2b1210', text: '#4a2621', muted: '#875a51', accent: '#d9401f', titleFont: 'display' },
];
export const DEFAULT_THEME = THEMES[0];
export const themeOf = (id?: string) => THEMES.find(theme => theme.id === id) ?? DEFAULT_THEME;
export const FONTS: Record<FontKey, { label: string; css: string }> = {
  sans: { label: 'Inter', css: "Inter, system-ui, 'Segoe UI', sans-serif" },
  display: { label: 'Sora', css: "Sora, Inter, system-ui, sans-serif" },
  serif: { label: 'Serifada', css: "Georgia, 'Times New Roman', serif" },
  mono: { label: 'Monoespaçada', css: "ui-monospace, 'Cascadia Mono', Menlo, Consolas, monospace" },
};

export function pageBackground(page: SlidePage, data: Pick<SlideData, 'background' | 'theme'>) {
  if (page.background) return page.background;
  return page.free ? data.background ?? '#06060a' : themeOf(data.theme).background;
}
/** Colors for a role in one object, ready to spread into an element. */
export const paint = (theme: SlideTheme, role: ColorRole): Pick<SlideItem, 'color' | 'colorRole'> => ({ color: theme[role], colorRole: role });
export const fill = (theme: SlideTheme, role: ColorRole): Pick<SlideItem, 'background' | 'backgroundRole'> => ({ background: theme[role], backgroundRole: role });

/** Recolors only what follows the theme. Colors picked by hand stay as they are. */
export function applyTheme(nodes: SlideNode[], theme: SlideTheme): SlideNode[] {
  return nodes.map(node => {
    const { colorRole, backgroundRole } = node.data;
    if (!colorRole && !backgroundRole) return node;
    return { ...node, data: {
      ...node.data,
      ...(colorRole && { color: theme[colorRole] }),
      ...(backgroundRole && { background: theme[backgroundRole] }),
      ...(colorRole === 'title' && node.data.kind === 'text' && { font: theme.titleFont }),
    } };
  });
}
/** Pick readable text for any background color. */
export function isLight(color: string) {
  const hex = color.replace('#', '');
  const full = hex.length < 6 ? [...hex.slice(0, 3)].map(c => c + c).join('') : hex.slice(0, 6);
  const [r, g, b] = [0, 2, 4].map(i => parseInt(full.slice(i, i + 2), 16));
  return (r * 299 + g * 587 + b * 114) / 1000 > 140;
}
