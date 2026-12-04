import { describe, expect, it } from 'vitest';
import { packageDir } from './notices.ts';

describe('packageDir', () => {
  const root = '/work/dashboard-ui';

  it('finds the package of a module under node_modules', () => {
    expect(packageDir(root, '/work/dashboard-ui/node_modules/solid-js/dist/solid.js')).toBe(
      '/work/dashboard-ui/node_modules/solid-js',
    );
  });

  it('keeps the scope of a scoped package', () => {
    expect(packageDir(root, '/w/node_modules/@codemirror/state/dist/index.js?v=1')).toBe(
      '/w/node_modules/@codemirror/state',
    );
  });

  it('takes the innermost node_modules of a nested dependency', () => {
    expect(packageDir(root, '/w/node_modules/a/node_modules/b/index.js')).toBe('/w/node_modules/a/node_modules/b');
  });

  it('leaves our own sources out', () => {
    expect(packageDir(root, '/work/dashboard-ui/src/App.tsx')).toBeUndefined();
  });

  it('leaves out an injected helper whose package is not installed', () => {
    expect(packageDir(root, '\0no-such-bundler/helper.js')).toBeUndefined();
  });
});
