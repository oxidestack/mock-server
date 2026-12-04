import { describe, expect, it } from 'vitest';
import { loadAfterBase } from './base-path.ts';

const built = [
  '<head>',
  '<script>/* base */</script>',
  '<title>MockServer</title>',
  '<script type="module" crossorigin src="./assets/index-a1.js"></script>',
  '<link rel="modulepreload" crossorigin href="./assets/shared-b2.js">',
  '<link rel="stylesheet" crossorigin href="./assets/index-c3.css">',
  '</head>',
].join('\n');

describe('loadAfterBase', () => {
  const html = loadAfterBase(built);

  it('leaves no asset URL in the markup, where the browser would fetch it before <base> is set', () => {
    expect(html).not.toMatch(/<script[^>]* src=|<link[^>]*(stylesheet|modulepreload)/);
  });

  it('loads the stylesheet, the preloads and the entry from a script, in that order', () => {
    const loader = /<script>(.*)<\/script>\n<\/head>/s.exec(html)?.[1] ?? '';
    expect(loader).toContain('"./assets/index-c3.css"');
    expect(loader.indexOf('index-c3.css')).toBeLessThan(loader.indexOf('shared-b2.js'));
    expect(loader.indexOf('shared-b2.js')).toBeLessThan(loader.indexOf('index-a1.js'));
  });

  it('keeps everything else', () => {
    expect(html).toContain('<script>/* base */</script>');
    expect(html).toContain('<title>MockServer</title>');
  });
});
