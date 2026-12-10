import { detectDocumentKind, isSupportedFilename, SUPPORTED_EXTENSIONS } from '@doclume/core';
import { readFileSync } from 'node:fs';
import { renderMarkdown, renderMarkdownWithMeta } from '../../packages/core/src/markdown.js';
import { stripTemplateTags } from '../../packages/core/src/template.js';

const tpl = (src: string): string => renderMarkdown(src, { kind: 'template' });

function dom(html: string): HTMLDivElement {
  const el = document.createElement('div');
  el.innerHTML = html;
  return el;
}

const pillTexts = (el: Element, selector = '.tpl-tag'): string[] =>
  Array.from(el.querySelectorAll(selector)).map((p) => p.textContent ?? '');

describe('detectDocumentKind', () => {
  it.each([
    ['post.njk', 'template'],
    ['post.NUNJUCKS', 'template'],
    ['prompt.j2', 'template'],
    ['page.jinja', 'template'],
    ['page.jinja2', 'template'],
    ['page.liquid', 'template'],
    ['blog/post.md.njk', 'template'],
    ['C:\\docs\\agent.prompt.j2', 'template'],
    ['layout.html.njk', 'template'],
    ['README.md', 'markdown'],
    ['agent.prompt', 'markdown'],
    ['notes.txt', 'markdown'],
    ['njk', 'markdown'],
    ['', 'markdown'],
  ] as const)('%s → %s', (name, kind) => {
    expect(detectDocumentKind(name)).toBe(kind);
  });

  it('knows which files are supported', () => {
    expect(isSupportedFilename('a.md.njk')).toBe(true);
    expect(isSupportedFilename('a.skill')).toBe(true);
    expect(isSupportedFilename('a.html')).toBe(false);
  });
});

describe('template tags', () => {
  it('renders output and inline statement tags as pills', () => {
    const el = dom(tpl('Hello {{- user.name -}}, you have {% if n %}items{% endif %}.'));

    expect(pillTexts(el, 'p .tpl-tag')).toEqual(['{{ user.name }}', '{% if n %}', '{% endif %}']);
  });

  it('renders a standalone statement line as a block marker, also around lists', () => {
    const el = dom(tpl('{% for item in items %}\n- {{ item }}\n{% endfor %}\nAfter.'));

    expect(pillTexts(el, '.tpl-block')).toEqual(['{% for item in items %}', '{% endfor %}']);
    expect(el.querySelectorAll('li')).toHaveLength(1);
    expect(el.querySelector('li')!.textContent).toBe('{{ item }}');
    expect(el.querySelector('p')!.textContent).toBe('After.');
  });

  it('keeps standalone tags inside nested list items', () => {
    const el = dom(tpl('- a\n  {% for x in xs %}\n  - {{ x }}\n  {% endfor %}\n- b'));

    expect(el.querySelectorAll(':scope > ul')).toHaveLength(1);
    const first = el.querySelector(':scope > ul > li')!;
    expect(pillTexts(first, '.tpl-block')).toEqual(['{% for x in xs %}', '{% endfor %}']);
    expect(first.querySelector('ul > li')!.textContent).toBe('{{ x }}');
    expect(el.querySelectorAll(':scope > ul > li')).toHaveLength(2);
  });

  it('keeps loop tags around table rows inside the table', () => {
    const el = dom(tpl('| a | b |\n|---|---|\n{% for r in rows %}\n| {{ r.a }} | {{ r.b }} |\n{% endfor %}\n\nAfter.'));

    expect(el.querySelectorAll('table')).toHaveLength(1);
    expect(el.querySelectorAll('tbody tr')).toHaveLength(3);
    expect(pillTexts(el, 'tbody .tpl-tag')).toEqual(['{% for r in rows %}', '{{ r.a }}', '{{ r.b }}', '{% endfor %}']);
    expect(el.querySelector('.tpl-block')).toBeNull();
    expect(el.querySelector('p')!.textContent).toBe('After.');
  });

  it('hides Jinja and Liquid comments', () => {
    const el = dom(
      tpl('{# line comment #}\nKeep {# inline #}this.\n{% comment %}\nhidden\n{% endcomment %}\nAnd {%- # liquid -%} that.'),
    );

    expect(el.textContent).not.toMatch(/comment|hidden|inline|liquid/);
    expect(el.textContent).toContain('Keep this.');
    expect(el.textContent).toMatch(/And\s+that\./);
  });

  it('hides a comment that wraps a fenced block', () => {
    const el = dom(tpl('{# start\n```\ncode\n```\nend #}\n\nVisible.'));

    expect(el.querySelector('pre')).toBeNull();
    expect(el.textContent!.trim()).toBe('Visible.');
  });

  it('does not treat heading attributes as comments', () => {
    const el = dom(tpl('## Intro {#intro}\n\nKeep me {# note #} tail.'));

    expect(el.querySelector('h2')!.textContent).toBe('Intro {#intro}');
    expect(el.querySelector('p')!.textContent).toMatch(/^Keep me\s+tail\.$/);
  });

  it('renders raw blocks without tag handling but with markdown', () => {
    const el = dom(tpl('{% raw %}**Use** {{ name }} [l](https://x.io/{id}) $x^{2}${% endraw %}'));

    expect(el.querySelector('.tpl-tag')).toBeNull();
    expect(el.querySelector('strong')!.textContent).toBe('Use');
    expect(el.textContent).toContain('Use {{ name }} l');
    expect(el.querySelector('a')!.getAttribute('href')).toBe('https://x.io/%7Bid%7D');
    expect(el.querySelector('.math-inline')!.textContent).toContain('x^{2}');
  });

  it('renders a raw block that wraps a fence', () => {
    const el = dom(tpl('{% raw %}\n```\n{{ x }}\n```\n{% endraw %}'));

    expect(el.querySelector('.tpl-tag, .tpl-block')).toBeNull();
    expect(el.querySelector('pre')!.textContent).toContain('{{ x }}');
  });

  it('leaves fenced and indented code untouched', () => {
    const el = dom(tpl('```\n{% if x %}\n{{ y }}\n{# c #}\n```\n\n    {# indented #}'));

    expect(el.querySelector('.tpl-tag, .tpl-block')).toBeNull();
    expect(el.querySelector('pre')!.textContent).toContain('{% if x %}\n{{ y }}\n{# c #}');
    expect(el.querySelectorAll('pre')[1]!.textContent).toContain('{# indented #}');
  });

  it('shows tags inside inline code as pills', () => {
    const el = dom(
      tpl('A `{% if hasAction("x") %}`**`x`**{% else %}y{% endif %}. Path `{{ id }}.json`, note `{# keep #}`, `<b>`.'),
    );

    const code = Array.from(el.querySelectorAll('p code'));
    expect(Array.from(el.querySelectorAll('.tpl-tag')).map((t) => t.textContent)).toEqual([
      '{% if hasAction("x") %}',
      '{% else %}',
      '{% endif %}',
      '{{ id }}',
    ]);
    expect(el.querySelector('.tpl-tag')!.closest('code')).toBeNull();
    expect(code.map((c) => c.textContent)).toEqual(['x', '{{ id }}.json', '{# keep #}', '<b>']);
    expect(code[1]!.querySelector('.tpl-tag')).not.toBeNull();
  });

  it('keeps inline code plain in markdown files', () => {
    const el = dom(renderMarkdown('Use `{{ z }}`.'));

    expect(el.querySelector('.tpl-tag')).toBeNull();
    expect(el.querySelector('code')!.textContent).toBe('{{ z }}');
  });

  it('only opens fences with up to three spaces of indent', () => {
    const el = dom(tpl('    ```\n    code\n\nafter {# c #} ok'));

    expect(el.querySelector('p')!.textContent).toMatch(/^after\s+ok$/);
  });

  it('escapes tag contents', () => {
    const el = dom(tpl('{{ "<img src=x onerror=alert(1)>" }}'));

    expect(el.querySelector('img')).toBeNull();
    expect(el.querySelector('.tpl-tag')!.textContent).toBe('{{ "<img src=x onerror=alert(1)>" }}');
  });

  it('leaves plain markdown output unchanged', () => {
    const src = 'Vue uses {{ msg }} and {% raw %}.\n\n{% if x %}\n\n{# note #}';

    expect(renderMarkdown(src, { kind: 'markdown' })).toBe(renderMarkdown(src));
    expect(renderMarkdown(src)).not.toContain('tpl-');
    expect(renderMarkdown(src)).toContain('{# note #}');
  });

  it('keeps pipes inside tags in table cells', () => {
    const el = dom(tpl('| a |\n|---|\n| {{ x | upper }} |\n{% for r in rows | sort %}\n| {{ r }} |\n{% endfor %}'));

    expect(pillTexts(el)).toEqual(['{{ x | upper }}', '{% for r in rows | sort %}', '{{ r }}', '{% endfor %}']);
    expect(el.querySelectorAll('td')).toHaveLength(4);
  });

  it('chains consecutive tag rows and ends the table at a blank line', () => {
    const el = dom(tpl('| a |\n|---|\n{% for r in rows %}\n{% if r %}\n| x |\n{% endif %}\n{% endfor %}\n\n{% endif %}'));

    expect(el.querySelectorAll('tbody tr')).toHaveLength(5);
    expect(el.querySelector('p')).toBeNull();
    expect(pillTexts(el, '.tpl-block__label')).toEqual(['{% endif %}']);
  });

  it('ignores raw and comment openers inside code spans and heading attributes', () => {
    const el = dom(tpl('# Intro {#intro .lead}\n\nWrap `{% raw %}` and `{#` tags.\n\nPara\n{% if x %}\n---'));

    expect(el.querySelectorAll('h2')).toHaveLength(0);
    expect(pillTexts(el, '.tpl-block__label')).toEqual(['{% if x %}']);
    expect(el.querySelector('hr')).not.toBeNull();
  });

  it('hides comments and keeps raw text when they open mid-line', () => {
    const el = dom(tpl('Intro {% comment %}\nsecret\n{% endcomment %}\n\nSee {% raw %}\n{{ x }}\n{% endraw %}'));

    expect(el.textContent).not.toMatch(/secret|comment/);
    expect(el.textContent).toContain('Intro');
    expect(el.textContent).toContain('{{ x }}');
    expect(el.querySelector('.tpl-tag, .tpl-block')).toBeNull();
  });

  it('keeps inline code inside raw plain', () => {
    const el = dom(tpl('{% raw %}\nUse `{{ name }}` here\n{% endraw %}'));

    expect(el.querySelector('.tpl-tag')).toBeNull();
    expect(el.querySelector('code')!.textContent).toBe('{{ name }}');
  });

  it('keeps quoted closers inside one tag', () => {
    const el = dom(tpl('A {{ "}}" }} and {% set s = \'%}\' %} b'));

    expect(pillTexts(el)).toEqual(['{{ "}}" }}', "{% set s = '%}' %}"]);
  });

  it('lists every template extension in the VS Code when clauses', () => {
    const pkg = readFileSync('packages/vscode/package.json', 'utf8');
    const exts = SUPPORTED_EXTENSIONS.filter((e) => detectDocumentKind(`a${e}`) === 'template').map((e) => e.slice(1));
    const clause = `resourceFilename =~ /\\\\.(${exts.join('|')})$/i`;

    const clauses = pkg.match(/resourceFilename =~ \/[^/]*\/i/g) ?? [];

    expect(clauses.length).toBeGreaterThan(0);
    expect(new Set(clauses)).toEqual(new Set([clause]));
  });

  it('shows raw tag text in the table of contents', () => {
    const { toc } = renderMarkdownWithMeta('# Hello {{ title }}\n\n{% if x %}\n\n## Next', { kind: 'template' });

    expect(toc.map((t) => t.text)).toEqual(['Hello {{ title }}', 'Next']);
  });
});

describe('stripTemplateTags', () => {
  it('drops tags and comments from the word count text', () => {
    const words = stripTemplateTags('{# skip me #}\nHello {{ user.name }} there {% if a %}friend{% endif %}')
      .trim()
      .split(/\s+/);

    expect(words).toEqual(['Hello', 'there', 'friend']);
  });

  it('keeps an unclosed tag from swallowing later lines', () => {
    expect(stripTemplateTags('Broken {{ tag\n\nstill counted }} here')).toContain('still counted');
  });
});
