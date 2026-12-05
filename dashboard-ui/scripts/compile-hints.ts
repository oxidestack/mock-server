// Chromium compiles a script's functions lazily, each on the main thread the first time it is called, unless the
// script starts with the `//# allFunctionsCalledOnLoad` hint: then V8 compiles them all eagerly, on the background
// thread that streams the script in. The entry chunk and the chunks it imports statically hold what runs before the
// shell's first render, so this Vite plugin puts the hint on them (after minification, which would drop a comment),
// and on no lazy chunk.
import type { Plugin } from 'vite';

export const COMPILE_HINT = '//# allFunctionsCalledOnLoad\n';

/** `code` with the eager-compilation hint as its first line. */
export function withCompileHint(code: string): string {
  return code.startsWith(COMPILE_HINT) ? code : COMPILE_HINT + code;
}

export function compileHintsPlugin(): Plugin {
  return {
    name: 'mock-server-compile-hints',
    apply: 'build',
    // After Vite's own generateBundle hooks, which put a line before the entry's code.
    generateBundle: {
      order: 'post',
      handler(_options, bundle) {
        for (const output of Object.values(bundle)) {
          if (output.type !== 'chunk' || !output.isEntry) continue;
          for (const name of new Set([output.fileName, ...output.imports])) {
            const chunk = bundle[name];
            if (chunk?.type === 'chunk') chunk.code = withCompileHint(chunk.code);
          }
        }
      },
    },
  };
}
