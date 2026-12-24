/** One piece of a release's changelog, as the Updates panel draws it. */
export type NotesBlock =
  | { readonly kind: "heading" | "text"; readonly text: string }
  | { readonly kind: "list"; readonly items: readonly string[] };

/** Bold and code marks are dropped; everything else, links and HTML included, stays plain text. */
const plain = (text: string): string => text.replaceAll("**", "").replaceAll("`", "");

/**
 * A changelog's headings, lists and paragraphs (`changelog/v*.md`), with wrapped lines joined.
 * The text comes from GitHub, so nothing in it becomes markup: only these three shapes are known.
 */
export function notesBlocks(notes: string): NotesBlock[] {
  const blocks: NotesBlock[] = [];
  let joins = false;
  for (const line of notes.split("\n").map((raw) => raw.trim())) {
    const last = blocks.at(-1);
    const heading = /^#{1,6}\s+(.*)$/.exec(line)?.[1];
    const item = /^[-*]\s+(.*)$/.exec(line)?.[1];
    if (line === "" || heading !== undefined) {
      if (heading !== undefined) blocks.push({ kind: "heading", text: plain(heading) });
      joins = false;
    } else if (item !== undefined) {
      if (last?.kind === "list") blocks[blocks.length - 1] = listOf(last.items, plain(item));
      else blocks.push(listOf([], plain(item)));
      joins = true;
    } else if (joins && last?.kind === "list") {
      const joined = `${last.items.at(-1)} ${plain(line)}`;
      blocks[blocks.length - 1] = listOf(last.items.slice(0, -1), joined);
    } else if (joins && last?.kind === "text") {
      blocks[blocks.length - 1] = { kind: "text", text: `${last.text} ${plain(line)}` };
    } else {
      blocks.push({ kind: "text", text: plain(line) });
      joins = true;
    }
  }
  return blocks;
}

function listOf(items: readonly string[], item: string): NotesBlock {
  return { kind: "list", items: [...items, item] };
}
