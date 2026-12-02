import DOMPurify from 'isomorphic-dompurify';

/**
 * Markdown → safe HTML for articles, rendered once on save (body_html). Ported from ComuniJob.
 *
 * A small renderer for the subset the webadmin editor writes (no external dependency):
 *   ## / ### / #### headings (a single # becomes ## — the page title is the only <h1>)
 *   paragraphs, line breaks, **bold**, *italic*, `code`, [link](url "title"), ![alt](url)
 *   - / * unordered and 1. ordered lists, > quotes, ``` code blocks ```, --- separators
 * Anything else stays as text. The output always goes through DOMPurify with an allow-list,
 * so whatever is typed can never inject scripts, styles or event handlers.
 * To support more syntax (tables…), swap the body of `markdownToHtml` for `marked`.
 */

const ALLOWED_TAGS = [
  'h2',
  'h3',
  'h4',
  'p',
  'br',
  'strong',
  'em',
  'code',
  'pre',
  'a',
  'img',
  'ul',
  'ol',
  'li',
  'blockquote',
  'hr',
];
const ALLOWED_ATTR = ['href', 'title', 'alt', 'src'];
/** http(s), mailto, tel and site-relative URLs only. */
const SAFE_URL = /^(?:https?:\/\/|mailto:|tel:|\/(?!\/)|#)/i;

const escapeHtml = (text: string) =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const safeUrl = (url: string) => (SAFE_URL.test(url.trim()) ? url.trim() : '#');

/** Inline syntax on an already escaped line. Code spans are kept out of the other rules. */
function inline(raw: string): string {
  const codes: string[] = [];
  let text = escapeHtml(raw).replace(/`([^`]+)`/g, (_m, code: string) => {
    codes.push(`<code>${code}</code>`);
    return `\u0000${codes.length - 1}\u0000`;
  });
  text = text
    .replace(
      /!\[([^\]]*)\]\(([^)\s]+)(?:\s+&quot;([^&]*)&quot;)?\)/g,
      (_m, alt: string, src: string, title?: string) =>
        `<img src="${safeUrl(src)}" alt="${alt}"${title ? ` title="${title}"` : ''}>`
    )
    .replace(
      /\[([^\]]+)\]\(([^)\s]+)(?:\s+&quot;([^&]*)&quot;)?\)/g,
      (_m, label: string, href: string, title?: string) => {
        const url = safeUrl(href);
        return `<a href="${url}"${title ? ` title="${title}"` : ''}>${label}</a>`;
      }
    )
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/__([^_]+)__/g, '<strong>$1</strong>')
    .replace(/(^|[^*])\*([^*\s][^*]*)\*/g, '$1<em>$2</em>')
    .replace(/(^|[^\w])_([^_\s][^_]*)_(?!\w)/g, '$1<em>$2</em>');
  // eslint-disable-next-line no-control-regex -- \u0000 marks the code placeholders above
  return text.replace(/\u0000(\d+)\u0000/g, (_m, i: string) => codes[Number(i)]);
}

type Block = { kind: 'p' | 'ul' | 'ol' | 'quote'; lines: string[] };

/** Unsanitised HTML of the supported Markdown. Use `renderMarkdown` for stored output. */
export function markdownToHtml(markdown: string): string {
  const lines = markdown.replace(/\r\n?/g, '\n').split('\n');
  const out: string[] = [];
  let block: Block | null = null;

  const flush = () => {
    if (!block) return;
    if (block.kind === 'p') out.push(`<p>${block.lines.map(inline).join('<br>')}</p>`);
    if (block.kind === 'quote') {
      out.push(`<blockquote><p>${block.lines.map(inline).join('<br>')}</p></blockquote>`);
    }
    if (block.kind === 'ul' || block.kind === 'ol') {
      const items = block.lines.map((item) => `<li>${inline(item)}</li>`).join('');
      out.push(`<${block.kind}>${items}</${block.kind}>`);
    }
    block = null;
  };
  const add = (kind: Block['kind'], line: string) => {
    if (block?.kind !== kind) {
      flush();
      block = { kind, lines: [] };
    }
    block!.lines.push(line);
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();

    if (trimmed.startsWith('```')) {
      flush();
      const code: string[] = [];
      while (++i < lines.length && !lines[i].trim().startsWith('```')) code.push(lines[i]);
      out.push(`<pre><code>${escapeHtml(code.join('\n'))}</code></pre>`);
      continue;
    }
    if (!trimmed) {
      flush();
      continue;
    }
    const heading = /^(#{1,6})\s+(.+?)\s*#*$/.exec(trimmed);
    if (heading) {
      flush();
      const level = Math.min(Math.max(heading[1].length, 2), 4);
      out.push(`<h${level}>${inline(heading[2])}</h${level}>`);
      continue;
    }
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      flush();
      out.push('<hr>');
      continue;
    }
    const bullet = /^[-*+]\s+(.*)$/.exec(trimmed);
    if (bullet) {
      add('ul', bullet[1]);
      continue;
    }
    const numbered = /^\d+[.)]\s+(.*)$/.exec(trimmed);
    if (numbered) {
      add('ol', numbered[1]);
      continue;
    }
    const quote = /^>\s?(.*)$/.exec(trimmed);
    if (quote) {
      add('quote', quote[1]);
      continue;
    }
    add('p', trimmed);
  }
  flush();
  return out.join('\n');
}

/**
 * Markdown → sanitised HTML, ready to store and render with dangerouslySetInnerHTML.
 * After sanitising, fixed attributes are added to the clean markup: external links open in a
 * new tab without access to this page, and images load lazily.
 */
export function renderMarkdown(markdown: string): string {
  const clean = DOMPurify.sanitize(markdownToHtml(markdown), {
    ALLOWED_TAGS,
    ALLOWED_ATTR,
    ALLOWED_URI_REGEXP: SAFE_URL,
  });
  return clean
    .replace(/<a href="(https?:\/\/[^"]*)"/g, '<a href="$1" rel="noopener noreferrer" target="_blank"')
    .replace(/<img /g, '<img loading="lazy" ');
}
