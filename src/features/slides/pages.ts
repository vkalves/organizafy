import { boundsOf, nodesOn, pageBox, pageIdOf, BOARD_ID, type SlideNode, type SlidePage } from './types';

export type Deck = { pages: SlidePage[]; nodes: SlideNode[] };

export function insertPage(deck: Deck, page: SlidePage, content: SlideNode[], afterId?: string): Deck {
  const at = deck.pages.findIndex(p => p.id === afterId);
  const index = at < 0 ? deck.pages.length : at + 1;
  return { pages: [...deck.pages.slice(0, index), page, ...deck.pages.slice(index)], nodes: [...deck.nodes, ...content] };
}
export function copyNodes(nodes: SlideNode[], pageId: string, offset = 0): SlideNode[] {
  return nodes.map(node => ({ ...node, id: crypto.randomUUID(), position: { x: node.position.x + offset, y: node.position.y + offset }, data: { ...node.data, page: pageId === BOARD_ID ? undefined : pageId } }));
}
export function duplicatePage(deck: Deck, id: string): Deck & { page: SlidePage | null } {
  const source = deck.pages.find(p => p.id === id);
  if (!source || source.free) return { ...deck, page: null };
  const page = { ...source, id: crypto.randomUUID() };
  return { ...insertPage(deck, page, copyNodes(nodesOn(deck.nodes, id), page.id), id), page };
}
/** A presentation always keeps at least one page. */
export function removePage(deck: Deck, id: string): Deck {
  if (deck.pages.length < 2) return deck;
  return { pages: deck.pages.filter(p => p.id !== id), nodes: deck.nodes.filter(n => pageIdOf(n) !== id) };
}
export function movePage(pages: SlidePage[], id: string, to: number): SlidePage[] {
  const from = pages.findIndex(p => p.id === id);
  const target = Math.max(0, Math.min(pages.length - 1, to));
  if (from < 0 || from === target) return pages;
  const next = [...pages];
  next.splice(target, 0, ...next.splice(from, 1));
  return next;
}
/** Turn the endless panel into a regular slide that frames everything already on it. */
export function boardToSlide(deck: Deck, background?: string): Deck & { page: SlidePage | null } {
  const board = deck.pages.find(p => p.free);
  if (!board) return { ...deck, page: null };
  const content = nodesOn(deck.nodes, board.id);
  const box = boundsOf(content) ? pageBox(board, content) : { x: 0, y: 0, width: board.width, height: board.height };
  const page: SlidePage = { id: crypto.randomUUID(), width: Math.round(box.width), height: Math.round(box.height), ...(background && { background }), ...(board.notes && { notes: board.notes }) };
  return {
    page,
    pages: deck.pages.map(p => p.id === board.id ? page : p),
    nodes: deck.nodes.map(n => pageIdOf(n) === board.id ? { ...n, position: { x: n.position.x - box.x, y: n.position.y - box.y }, data: { ...n.data, page: page.id } } : n),
  };
}
