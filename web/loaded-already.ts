import type { Plugin } from 'vite';

/**
 * Vite writes beside every `import()` the files to preload with it. For an import in the app's first
 * file, those the page has started with are named too, some sixty times over: the browser has them, so
 * they are left out of the lists. Only bytes: what loads, and when, is the same.
 */
export function loadedAlready(): Plugin {
  let first = '';
  const have = new Set<string>();
  return {
    name: 'tradoor-loaded-already',
    apply: 'build',
    enforce: 'pre',
    config: () => ({
      build: {
        modulePreload: {
          resolveDependencies: (_file: string, deps: string[], { hostId, hostType }: { hostId: string; hostType: 'html' | 'js' }) =>
            hostType === 'js' && hostId === first ? deps.filter((d) => !have.has(d)) : deps,
        },
      },
    }),
    generateBundle: {
      order: 'pre',
      handler(_options, bundle) {
        first = '';
        have.clear();
        const add = (file: string) => {
          const chunk = bundle[file];
          if (have.has(file) || chunk?.type !== 'chunk') return;
          have.add(file);
          chunk.imports.forEach(add);
        };
        for (const c of Object.values(bundle))
          if (c.type === 'chunk' && c.isEntry && c.name === 'index') {
            first = c.fileName;
            add(c.fileName);
          }
      },
    },
  };
}
