// What a convention skill says about where it applies: its `paths:` globs
// and the packages of its `metadata.mochi-requires`. The hook that injects a
// convention and the registry that names the conventions for mochi's
// scripts both read it here. mochi-react and mochi-python keep the same copy
// of this file.
import { readFileSync } from 'node:fs';

export const globToRegExp = (glob) =>
  new RegExp(
    `^${glob
      .replace(/[.+^${}()|[\]\\]/g, '\\$&')
      .replace(/\*\*\//g, '\u0000')
      .replace(/\*\*/g, '\u0001')
      .replace(/\*/g, '[^/]*')
      .replace(/\?/g, '[^/]')
      .replace(/\u0000/g, '(?:.*/)?')
      .replace(/\u0001/g, '.*')}$`,
  );

// The body, the `paths:` globs, and the required packages of a skill file.
// `requires` is [] without `mochi-requires`, and null when its value is not
// one double-quoted, space-separated list: such a skill never applies,
// rather than applying everywhere.
export function readSkill(file) {
  const [, frontmatter = '', body = ''] = readFileSync(file, 'utf8').match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/) ?? [];
  const pathsBlock = frontmatter.match(/^paths:\n((?:[ \t]+-.*(?:\n|$))+)/m)?.[1] ?? '';
  const paths = [...pathsBlock.matchAll(/-\s*"?([^"\n]+?)"?\s*$/gm)].map((m) => m[1]);
  const metadataBlock = frontmatter.match(/^metadata:\n((?:[ \t]+.*(?:\n|$))+)/m)?.[1] ?? '';
  const requiresValue = metadataBlock.match(/^[ \t]+mochi-requires:(.*)$/m)?.[1];
  let requires = [];
  if (requiresValue !== undefined) {
    const packages = requiresValue.trim().match(/^"([\w@/.\- ]+)"$/)?.[1].trim().split(/\s+/);
    requires = packages?.[0] ? packages : null;
  }
  return { body, paths, requires };
}
