import { storage } from '@/lib/storage';
import { useRef, useState } from 'react';
import { Copy, FileText, MoreVertical, PencilLine, Play, Plus, Presentation, Search, Trash2, Upload } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/contexts/AuthContext';
import { useSupabaseCrud } from '@/hooks/useSupabaseCrud';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { disposableFiles } from '@/features/slides/files';
import { readSlideFile } from '@/features/slides/import';
import { NewDeckDialog } from '@/features/slides/NewDeckDialog';
import { SlidePreview } from '@/features/slides/SlidePreview';
import { SlidesEditor } from '@/features/slides/SlidesEditor';
import { pageBackground } from '@/features/slides/theme';
import { isSlideData, nodesOn, pagesOf, type SlideData, type SlideRow } from '@/features/slides/types';

type Opened = { row: SlideRow; fit?: boolean; present?: boolean };
const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;
const coverOf = (data: SlideData) => { const pages = pagesOf(data); return pages.find(page => !page.free || nodesOn(data.nodes, page.id).length) ?? pages[0]; };

// The existing owner-protected mind_maps JSONB store also supports presentations.
// A discriminator keeps slides out of the tree editor; no database migration is required.
export default function Slides() {
  const { user } = useAuth();
  const { data, loading, create, update, remove } = useSupabaseCrud<SlideRow>('mind_maps', 'updated_at');
  const [open, setOpen] = useState<Opened | null>(null);
  const importInput = useRef<HTMLInputElement>(null);
  const busyRef = useRef(false);
  const [importing, setImporting] = useState(false);
  const [importError, setImportError] = useState('');
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState('recent');
  const [newDeck, setNewDeck] = useState<'template' | 'text' | null>(null);
  const [creating, setCreating] = useState(false);
  const [renaming, setRenaming] = useState<SlideRow | null>(null);
  const [name, setName] = useState('');
  const [deleteRow, setDeleteRow] = useState<SlideRow | null>(null);
  const [deleting, setDeleting] = useState(false);
  const all = data.filter(row => isSlideData(row.data));
  const slides = all.filter(row => row.title.toLocaleLowerCase('pt-BR').includes(query.trim().toLocaleLowerCase('pt-BR'))).sort((a, b) => sort === 'name' ? a.title.localeCompare(b.title, 'pt-BR') : sort === 'size' ? pagesOf(b.data).length - pagesOf(a.data).length || b.data.nodes.length - a.data.nodes.length : Date.parse(b.updated_at) - Date.parse(a.updated_at));
  const createDeck = async (title: string, content: SlideData, openIt = true) => {
    if (busyRef.current) return null;
    busyRef.current = true;
    setCreating(true);
    try { const row = await create({ title: title.slice(0, 140), data: content }); if (row && openIt) { setNewDeck(null); setOpen({ row }); } return row; }
    finally { busyRef.current = false; setCreating(false); }
  };
  const importFile = async (files: FileList | null) => {
    if (!files?.length || busyRef.current || loading) return;
    if (files.length !== 1) { setImportError('Importe uma apresentação por vez.'); return; }
    busyRef.current = true;
    setImporting(true);
    setImportError('');
    try {
      const presentation = await readSlideFile(files[0]);
      const row = await create(presentation);
      if (!row) throw new Error('Não foi possível salvar a apresentação. Tente novamente.');
      setOpen({ row, fit: true });
      toast.success('Apresentação importada. Tudo pronto para editar.');
    } catch (error) { setImportError(error instanceof Error ? error.message : 'Não foi possível importar esse arquivo.'); }
    finally { busyRef.current = false; setImporting(false); }
  };
  if (open && user) return <SlidesEditor key={open.row.id} row={open.row} userId={user.id} fitOnOpen={!!open.fit} presentOnOpen={open.present} onBack={() => setOpen(null)}
    onSave={async (title, next) => !!await update(open.row.id, { title, data: next }, { silent: true })}
    onUpload={async file => {
      const fileName = file.name.replace(/[^\w.-]+/g, '_').slice(-90);
      const storagePath = `${user.id}/slides/${open.row.id}/${crypto.randomUUID()}-${fileName}`;
      const { error } = await storage.from('media').upload(storagePath, file, { contentType: file.type, upsert: false });
      if (error) throw error;
      return { storagePath, src: storage.from('media').getPublicUrl(storagePath).data.publicUrl };
    }} />;
  const busy = creating || importing || loading;
  const rename = async () => { if (!renaming || !name.trim()) return; const row = renaming; setRenaming(null); if (name.trim() !== row.title) await update(row.id, { title: name.trim() }); };
  const deletePresentation = async () => {
    if (!deleteRow || !user) return;
    setDeleting(true);
    try {
      // Delete owned media only after the board is removed. Listing also includes removed/undone uploads.
      if (!await remove(deleteRow.id)) return;
      try { localStorage.removeItem(`organizafyd:slides:${user.id}:${deleteRow.id}`); } catch { /* Cache may be disabled. */ }
      const { data: files, error: listError } = await storage.from('media').list(`${user.id}/slides/${deleteRow.id}`, { limit: 1000 });
      const paths = disposableFiles(deleteRow, all.filter(row => row.id !== deleteRow.id), user.id, listError ? [] : (files ?? []).map(f => f.name));
      if (paths.length) {
        const { error } = await storage.from('media').remove(paths);
        if (error) toast.warning('Apresentação excluída. Alguns arquivos não puderam ser limpos.');
      }
      setDeleteRow(null);
    } finally { setDeleting(false); }
  };
  return <div className="mx-auto min-w-0 max-w-5xl space-y-5">
    <header className="page-header">
      <div>
        <h1 className="page-title">Slides</h1>
        <p className="page-subtitle">Monte, apresente e exporte suas apresentações.</p>
      </div>
      <div className="page-actions">
        <button disabled={busy} onClick={() => setNewDeck('template')} className="silver-button inline-flex h-10 items-center justify-center gap-2 rounded-[10px] px-4 text-sm font-medium disabled:opacity-50"><Plus className="h-4 w-4" />Nova apresentação</button>
      </div>
    </header>
    <section className="panel p-4 sm:p-5" aria-label="Importar slide" onDragOver={e => { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; }} onDrop={e => { e.preventDefault(); void importFile(e.dataTransfer.files); }}>
      <div className="flex flex-wrap items-center justify-between gap-4"><div><h2 className="section-title">Já tem o conteúdo?</h2><p className="mt-1 text-xs text-muted-foreground">Cole um texto do ChatGPT, ou arraste para cá um arquivo .md, .txt ou .json (até 10 MB). <a href="/templates/slide-organizafy.json" download className="underline underline-offset-4 hover:text-foreground">Baixar arquivo modelo</a></p></div>
        <div className="flex flex-wrap gap-2"><button disabled={busy} onClick={() => setNewDeck('text')} className="flex h-9 items-center gap-2 rounded-lg border border-border bg-secondary px-3.5 text-xs font-medium hover:bg-accent disabled:opacity-50"><FileText className="h-4 w-4" />Colar texto</button>
          <button disabled={busy} onClick={() => importInput.current?.click()} className="flex h-9 items-center gap-2 rounded-lg border border-border bg-secondary px-3.5 text-xs font-medium hover:bg-accent disabled:opacity-50"><Upload className="h-4 w-4" />{importing ? 'Importando…' : 'Escolher arquivo'}</button></div></div>
      <input ref={importInput} hidden type="file" accept=".json,.md,.markdown,.txt,application/json,text/markdown,text/plain" aria-label="Arquivo de slide" onChange={e => { void importFile(e.target.files); e.target.value = ''; }} />
      {importing && <p role="status" className="mt-3 text-xs text-muted-foreground">Preparando e salvando sua apresentação…</p>}
      {importError && <p role="alert" className="mt-3 text-xs text-destructive">{importError}</p>}
    </section>
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="relative min-w-0 flex-1 sm:max-w-sm"><Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" /><input aria-label="Buscar apresentações" placeholder="Buscar apresentações…" value={query} onChange={e => setQuery(e.target.value)} className="h-10 w-full rounded-[10px] border border-border bg-card pl-9 pr-4 text-sm focus:border-foreground/35 focus:outline-none" /></div>
      <div className="flex items-center gap-3"><p className="text-xs text-muted-foreground">{plural(slides.length, 'apresentação', 'apresentações')}</p><select aria-label="Ordenar apresentações" value={sort} onChange={e => setSort(e.target.value)} className="h-10 rounded-[10px] border border-border bg-card px-3 text-sm focus:border-foreground/35 focus:outline-none"><option value="recent">Editadas recentemente</option><option value="name">Nome: A–Z</option><option value="size">Mais slides</option></select></div>
    </div>
    {loading ? <p className="py-12 text-center text-sm text-muted-foreground">Carregando apresentações…</p> : !slides.length ? <div className="empty-state py-14"><Presentation className="h-7 w-7 text-muted-foreground/50" /><h2><strong>{query ? 'Nenhuma apresentação encontrada' : 'Sua primeira apresentação começa aqui'}</strong></h2><p>{query ? 'Tente outro nome.' : 'Escolha um modelo pronto ou cole um texto para virar slides.'}</p></div>
      : <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-3">{slides.map(row => {
        const cover = coverOf(row.data), count = pagesOf(row.data).filter(page => !page.free).length;
        const background = pageBackground(cover, row.data);
        return <article key={row.id} className="panel slides-card">
          <button onClick={() => setOpen({ row })} aria-label={`Abrir ${row.title}`} className={`slides-card-view ${cover.free ? 'is-board' : ''}`} style={cover.free ? { backgroundColor: background, backgroundImage: row.data.showGrid === false ? 'none' : 'radial-gradient(hsl(0 0% 15%) 1px, transparent 1px)' } : undefined}><SlidePreview page={cover} nodes={nodesOn(row.data.nodes, cover.id)} background={cover.free ? undefined : background} className="slides-card-drawing" /></button>
          <div className="slides-card-actions"><div><h2 className="truncate text-sm font-medium" title={row.title}>{row.title}</h2><p className="mt-0.5 truncate text-xs text-muted-foreground">{count ? plural(count, 'slide', 'slides') : 'Painel livre'} · {new Date(row.updated_at).toLocaleDateString('pt-BR')}</p></div>
            <button aria-label={`Apresentar ${row.title}`} title="Apresentar" onClick={() => setOpen({ row, present: true })}><Play /></button>
            <DropdownMenu modal={false}><DropdownMenuTrigger asChild><button aria-label={`Mais opções de ${row.title}`} title="Mais opções"><MoreVertical /></button></DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="slides-toolbar-dropdown">
                <DropdownMenuItem onSelect={() => { setName(row.title); setRenaming(row); }}><PencilLine />Renomear</DropdownMenuItem>
                <DropdownMenuItem disabled={busy} onSelect={() => void createDeck(`${row.title.slice(0, 130)} (cópia)`, row.data, false)}><Copy />Duplicar</DropdownMenuItem>
                <DropdownMenuSeparator /><DropdownMenuItem onSelect={() => setDeleteRow(row)}><Trash2 />Excluir</DropdownMenuItem>
              </DropdownMenuContent></DropdownMenu></div>
        </article>;
      })}</div>}
    <NewDeckDialog open={!!newDeck} start={newDeck ?? 'template'} busy={creating} onClose={() => setNewDeck(null)} onCreate={(title, content) => void createDeck(title, content)} />
    <Dialog open={!!renaming} onOpenChange={v => { if (!v) setRenaming(null); }}><DialogContent><DialogHeader><DialogTitle>Renomear apresentação</DialogTitle><DialogDescription className="sr-only">Digite o novo nome</DialogDescription></DialogHeader><form className="grid gap-4" onSubmit={e => { e.preventDefault(); void rename(); }}><input autoFocus aria-label="Novo nome" maxLength={140} value={name} onFocus={e => e.target.select()} onChange={e => setName(e.target.value)} className="h-10 rounded-[10px] border border-border bg-secondary px-3 text-sm" /><div className="flex justify-end gap-2"><button type="button" className="rounded-lg border border-border px-4 py-2 text-sm" onClick={() => setRenaming(null)}>Cancelar</button><button disabled={!name.trim()} className="silver-button rounded-lg px-4 py-2 text-sm font-medium">Salvar nome</button></div></form></DialogContent></Dialog>
    <Dialog open={!!deleteRow} onOpenChange={v => { if (!v && !deleting) setDeleteRow(null); }}><DialogContent><DialogHeader><DialogTitle>Excluir apresentação?</DialogTitle></DialogHeader><DialogDescription>“{deleteRow?.title}” será removida. Esta ação não pode ser desfeita.</DialogDescription><div className="flex justify-end gap-2"><button disabled={deleting} className="rounded-lg border border-border px-4 py-2 text-sm" onClick={() => setDeleteRow(null)}>Cancelar</button><button disabled={deleting} className="rounded-lg bg-destructive px-4 py-2 text-sm text-destructive-foreground" onClick={() => void deletePresentation()}>{deleting ? 'Excluindo…' : 'Excluir'}</button></div></DialogContent></Dialog>
  </div>;
}
