import { useMemo, type ReactNode } from 'react';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { buildLayout, LAYOUTS, type LayoutId } from './layouts';
import { SlidePreview } from './SlidePreview';
import type { SlideTheme } from './theme';

/** Pick the starting layout of a new slide by looking at it. */
export function LayoutMenu({ size, theme, onPick, children, align = 'start' }: { size: { width: number; height: number }; theme: SlideTheme; onPick: (layout: LayoutId) => void; children: ReactNode; align?: 'start' | 'center' }) {
  const options = useMemo(() => LAYOUTS.map(layout => {
    const page = { id: layout.id, width: size.width, height: size.height };
    return { ...layout, page, nodes: buildLayout(layout.id, page, theme) };
  }), [size.width, size.height, theme]);
  return <DropdownMenu modal={false}>
    <DropdownMenuTrigger asChild>{children}</DropdownMenuTrigger>
    <DropdownMenuContent align={align} sideOffset={8} className="slides-toolbar-dropdown slides-layout-menu z-[120]">
      {options.map(option => <DropdownMenuItem key={option.id} className="slides-layout-option" onSelect={() => onPick(option.id)}>
        <SlidePreview page={option.page} nodes={option.nodes} background={theme.background} className="slides-layout-thumb" /><span>{option.label}</span>
      </DropdownMenuItem>)}
    </DropdownMenuContent>
  </DropdownMenu>;
}
