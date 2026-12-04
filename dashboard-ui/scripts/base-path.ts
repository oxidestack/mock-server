// index.html's first script sets <base href> from the page's path, so relative asset URLs resolve under the page's own
// `.../mockserver/dashboard/` whether it was reached with the trailing slash or without, and under any path prefix.
// A browser's preload scanner reads asset URLs from the markup before that script has run, and would fetch them
// against the page's URL instead (`/mockserver/assets/…` for `/mockserver/dashboard`): a wasted, failing request per
// asset. So the built page names no asset in its markup: this Vite plugin replaces the entry's script, its preloads and
// its stylesheets with one inline script that adds them once <base> is in place.
import type { Plugin } from 'vite';

const TAG = /[ \t]*<(script|link)\b([^>]*)>(?:<\/script>)?\n?/g;

/** The built index.html with its entry, preloads and stylesheets loaded by a script after <base> is set. */
export function loadAfterBase(html: string): string {
  const styles: string[] = [];
  const preloads: string[] = [];
  const entries: string[] = [];
  const rest = html.replace(TAG, (tag, name: string, attributes: string) => {
    const url = /\b(?:src|href)="([^"]+)"/.exec(attributes)?.[1];
    if (url === undefined) return tag;
    if (name === 'script' && /\btype="module"/.test(attributes)) entries.push(url);
    else if (name === 'link' && /\brel="stylesheet"/.test(attributes)) styles.push(url);
    else if (name === 'link' && /\brel="modulepreload"/.test(attributes)) preloads.push(url);
    else return tag;
    return '';
  });
  const loader =
    `<script>(function(d){function a(t,p){var e=d.createElement(t);for(var k in p)e[k]=p[k];d.head.appendChild(e)}` +
    `${JSON.stringify(styles)}.forEach(function(u){a('link',{rel:'stylesheet',href:u})});` +
    `${JSON.stringify(preloads)}.forEach(function(u){a('link',{rel:'modulepreload',crossOrigin:'',href:u})});` +
    `${JSON.stringify(entries)}.forEach(function(u){a('script',{type:'module',crossOrigin:'',src:u})})})(document)</script>\n`;
  return rest.replace('</head>', `${loader}</head>`);
}

export function basePathPlugin(): Plugin {
  return {
    name: 'mock-server-load-after-base',
    apply: 'build',
    transformIndexHtml: { order: 'post', handler: loadAfterBase },
  };
}
