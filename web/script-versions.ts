/**
 * The pages copied as they are (public/*.html) load scripts that keep their
 * names (`/doc.js`), and those may be kept by a browser for hours, while the
 * page itself is asked for afresh each time: a deploy then met a new page with
 * its old script. Each such script is named with a piece of its content's hash
 * (`/doc.js?v=…`), so a new script is a new address the moment its page is.
 */
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import type { Plugin } from 'vite';

/** `html` with every `src="/name.js"` that `hashOf` knows carrying `?v=` and its hash. */
export function versioned(html: string, hashOf: (name: string) => string | null): string {
  return html.replace(/(<script\b[^>]*\bsrc=")\/([\w-]+\.js)(")/g, (whole, before: string, name: string, after: string) => {
    const hash = hashOf(name);
    return hash ? `${before}/${name}?v=${hash}${after}` : whole;
  });
}

/** Every .html file under `dir`, as paths from it. */
function htmlFiles(dir: string, from = ''): string[] {
  return readdirSync(`${dir}/${from}`).flatMap((name) => {
    const path = from + name;
    if (statSync(`${dir}/${path}`).isDirectory()) return htmlFiles(dir, `${path}/`);
    return path.endsWith('.html') ? [path] : [];
  });
}

export function scriptVersions(): Plugin {
  let out = 'dist';
  return {
    name: 'tradoor-script-versions',
    apply: 'build',
    configResolved(config) {
      out = config.build.outDir;
    },
    // Once the pages and the public files are on disk, and before compress(), which stands after
    // it in vite.config.ts: nginx sends the compressed copy, so a page versioned later goes out
    // without its versions. Nothing here waits, so the two cannot overlap.
    writeBundle() {
      const hashes = new Map<string, string>();
      for (const name of readdirSync(out).filter((f) => f.endsWith('.js'))) {
        hashes.set(name, createHash('sha256').update(readFileSync(`${out}/${name}`)).digest('hex').slice(0, 10));
      }
      const hashOf = (name: string) => (existsSync(`${out}/${name}`) ? (hashes.get(name) ?? null) : null);
      // The learn pages sit in folders of their own (learn/{page}/index.html).
      for (const file of htmlFiles(out)) {
        const path = `${out}/${file}`;
        const html = new TextDecoder().decode(readFileSync(path));
        const next = versioned(html, hashOf);
        if (next !== html) writeFileSync(path, new TextEncoder().encode(next));
      }
    },
  };
}
