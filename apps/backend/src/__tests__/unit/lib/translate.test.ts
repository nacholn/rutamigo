import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  assembleMarkdown,
  fitLength,
  planMarkdown,
  tagInline,
  translateArticleFields,
  TranslationFailedError,
  TranslationUnavailableError,
  untagInline,
} from '@/lib/translate';

const fetchMock = vi.fn();

/** A translator that answers every segment with itself (or `map`), as DeepL / Google do. */
const deeplAnswer = (map: (t: string) => string = (t) => t) =>
  fetchMock.mockImplementationOnce(async (_url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body)) as { text: string[] };
    return new Response(JSON.stringify({ translations: body.text.map((text) => ({ text: map(text) })) }));
  });
const googleAnswer = (map: (t: string) => string = (t) => t) =>
  fetchMock.mockImplementationOnce(async (_url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body)) as { q: string[] };
    return new Response(JSON.stringify({ data: { translations: body.q.map((q) => ({ translatedText: map(q) })) } }));
  });

beforeEach(() => {
  vi.stubGlobal('fetch', fetchMock);
  fetchMock.mockReset();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  delete process.env.DEEPL_API_KEY;
  delete process.env.GOOGLE_TRANSLATE_API_KEY;
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('markdown tagging', () => {
  it('turns inline syntax into tags and back, keeping URLs and code untouched', () => {
    const line = 'Ver **la ruta** y *más* en [la guía](https://ex.com/a?b=1&c=2) `npm run` https://rutamigo.com & <x>';
    const tagged = tagInline(line);
    expect(tagged.xml).toContain('<b>la ruta</b>');
    expect(tagged.xml).toContain('<i>más</i>');
    expect(tagged.xml).toMatch(/<a id="\d+">la guía<\/a>/);
    expect(tagged.xml).not.toContain('https://');
    expect(tagged.xml).toContain('&amp; &lt;x&gt;');
    expect(untagInline(tagged.xml, tagged.tokens)).toBe(line);
  });

  it('translates image alt texts but not their URL', () => {
    const tagged = tagInline('![Fachada](/uploads/images/articles/x_768.webp)');
    expect(tagged.xml).toMatch(/^<m id="0">Fachada<\/m>$/);
    expect(untagInline(tagged.xml.replace('Fachada', 'Front'), tagged.tokens)).toBe(
      '![Front](/uploads/images/articles/x_768.webp)'
    );
  });

  it('accepts self-closing tags in either form and drops unknown leftovers', () => {
    const tagged = tagInline('Run `x` now');
    expect(untagInline('Ejecuta <x id="0"></x> ya <span>', tagged.tokens)).toBe('Ejecuta `x` ya ');
    expect(untagInline('Ejecuta <x id="0" /> ya', tagged.tokens)).toBe('Ejecuta `x` ya');
  });

  it('keeps block prefixes, code blocks, blank lines and separators out of the request', () => {
    const md = ['## Título', '', '- uno', '1. dos', '> cita', '---', '```', 'const a = 1;', '```', 'Fin'].join('\n');
    const plan = planMarkdown(md);
    expect(plan.segments).toEqual(['Título', 'uno', 'dos', 'cita', 'Fin']);
    expect(assembleMarkdown(plan, ['Title', 'one', 'two', 'quote', 'End'])).toBe(
      ['## Title', '', '- one', '1. two', '> quote', '---', '```', 'const a = 1;', '```', 'End'].join('\n')
    );
  });

  it('cuts texts that grew past their column at a word boundary', () => {
    expect(fitLength('short', 10)).toBe('short');
    expect(fitLength('one two three four', 15)).toBe('one two three');
  });
});

describe('translateArticleFields', () => {
  it('throws TranslationUnavailableError without any key', async () => {
    await expect(translateArticleFields({ title: 'Hola' }, 'es', 'en')).rejects.toBeInstanceOf(
      TranslationUnavailableError
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('uses DeepL (free host for :fx keys) in one batched request and proposes a slug', async () => {
    process.env.DEEPL_API_KEY = 'abc:fx';
    deeplAnswer((t) => t.replace('Quedada en la sierra', 'Meetup in the mountains').replace('Texto', 'Text'));
    const result = await translateArticleFields(
      { title: 'Quedada en la sierra', bodyMd: '## Texto\n\n[enlace](/es/groups)', metaTitle: '' },
      'es',
      'en'
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://api-free.deepl.com/v2/translate');
    const body = JSON.parse(String(init.body));
    expect(body).toMatchObject({ source_lang: 'ES', target_lang: 'EN-GB', tag_handling: 'xml' });
    expect(body.text).toEqual(['Quedada en la sierra', 'Texto', '<a id="0">enlace</a>']);
    expect(result).toEqual({
      provider: 'deepl',
      slug: 'meetup-in-the-mountains',
      fields: { title: 'Meetup in the mountains', bodyMd: '## Text\n\n[enlace](/es/groups)' },
    });
  });

  it('falls back to Google when DeepL fails (quota) and unescapes its HTML entities', async () => {
    process.env.DEEPL_API_KEY = 'paid-key';
    process.env.GOOGLE_TRANSLATE_API_KEY = 'g-key';
    fetchMock.mockResolvedValueOnce(new Response('quota', { status: 456 }));
    googleAnswer(() => 'Rock &amp; roll &#39;run&#39;');
    const result = await translateArticleFields({ title: 'Roca y carrera' }, 'es', 'en');
    expect(fetchMock.mock.calls[0][0]).toBe('https://api.deepl.com/v2/translate');
    expect(fetchMock.mock.calls[1][0]).toBe('https://translation.googleapis.com/language/translate/v2');
    expect(JSON.parse(String((fetchMock.mock.calls[1][1] as RequestInit).body))).toMatchObject({
      source: 'es',
      target: 'en',
      format: 'html',
    });
    expect(result).toMatchObject({ provider: 'google', fields: { title: "Rock & roll 'run'" } });
  });

  it('throws TranslationFailedError when every provider fails', async () => {
    process.env.DEEPL_API_KEY = 'k';
    process.env.GOOGLE_TRANSLATE_API_KEY = 'g';
    fetchMock.mockResolvedValue(new Response('boom', { status: 500 }));
    await expect(translateArticleFields({ title: 'Hola' }, 'es', 'en')).rejects.toBeInstanceOf(TranslationFailedError);
  });

  it('cuts results to the column sizes', async () => {
    process.env.GOOGLE_TRANSLATE_API_KEY = 'g';
    googleAnswer(() => 'word '.repeat(30));
    const result = await translateArticleFields({ metaTitle: 'Título SEO' }, 'es', 'en');
    expect(result.fields.metaTitle!.length).toBeLessThanOrEqual(70);
    expect(result.slug).toBeNull();
  });
});
