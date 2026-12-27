import { useState } from 'react';
import { toast } from 'sonner';
import type { SlideData } from './types';

export type ExportKind = 'pdf' | 'pptx' | 'png' | 'png-one' | 'json';

/** Exporters are loaded on demand: most visits never need them. */
export function useSlideExport() {
  const [exporting, setExporting] = useState(false);
  const run = async (kind: ExportKind, title: string, data: SlideData, index?: number) => {
    if (exporting) return;
    setExporting(true);
    const waiting = kind === 'json' ? undefined : toast.loading('Preparando seu arquivo…');
    try {
      let missing = 0;
      if (kind === 'json') (await import('./export/json')).exportJson(title, data);
      if (kind === 'pdf') await (await import('./export/print')).exportPdf(title, data);
      if (kind === 'pptx') missing = await (await import('./export/pptx')).exportPptx(title, data);
      if (kind === 'png' || kind === 'png-one') missing = await (await import('./export/png')).exportPng(title, data, kind === 'png-one' ? index : undefined);
      if (missing) toast.warning(`${missing === 1 ? 'Uma imagem ficou' : `${missing} imagens ficaram`} de fora porque o site de origem não permite copiar. No PDF elas aparecem.`);
      else if (kind !== 'pdf') toast.success('Arquivo pronto. Confira seus downloads.');
    } catch (error) { toast.error(error instanceof Error && !/^[A-Z][a-z]+Error/.test(error.name + error.message) ? error.message : 'Não foi possível exportar. Tente novamente.'); }
    finally { if (waiting !== undefined) toast.dismiss(waiting); setExporting(false); }
  };
  return { exporting, run };
}
