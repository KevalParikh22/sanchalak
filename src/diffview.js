// Compact diffs: what the controller (and review workers) read instead of raw `git diff`.
// Whitespace-only changes, lockfiles, build output and source maps are left out (listed, not shown), context is
// 2 lines, and very long files are cut. The full diff stays one `git diff` away.
import * as git from './git.js';

// generated or vendored: listed with their line counts, never shown
const NOISE = /(^|\/)(package-lock\.json|npm-shrinkwrap\.json|yarn\.lock|pnpm-lock\.yaml|bun\.lockb?|composer\.lock|Cargo\.lock|poetry\.lock|uv\.lock|Pipfile\.lock|Gemfile\.lock|go\.sum|flake\.lock)$|\.min\.(js|css)$|\.map$|\.snap$|(^|\/)(dist|build|out|vendor|node_modules|coverage|\.next)\//;
const ARGS = ['-w', '-U2', '--find-renames'];

function splitFiles(raw) {
  return raw.split(/^(?=diff --git )/m).filter((c) => c.startsWith('diff --git')).map((chunk) => {
    const m = chunk.match(/^\+\+\+ b\/(.+)$/m) || chunk.match(/^--- a\/(.+)$/m) || chunk.match(/^diff --git a\/.+ b\/(.+)$/m);
    const lines = chunk.split('\n');
    const add = lines.filter((l) => l.startsWith('+') && !l.startsWith('+++')).length;
    const del = lines.filter((l) => l.startsWith('-') && !l.startsWith('---')).length;
    return { path: m ? m[1].trim() : '?', chunk, add, del, binary: /^Binary files /m.test(chunk), isNew: /^new file mode/m.test(chunk) || /^--- \/dev\/null/m.test(chunk) };
  });
}

/**
 * opts: { range } for `git diff <range>` (e.g. "HEAD...sanchalak/T3"), or { base } for the working tree against
 * a commit plus untracked files (default base HEAD). maxFileLines caps each file's shown lines;
 * maxTotalChars (when > 0) caps total diff output across all files.
 */
export function compactDiff(root, { range, base = 'HEAD', maxFileLines = 200, maxTotalChars = 0 } = {}) {
  let files, full = 0;
  // a range is passed to git as is: one starting with "-" would be read as an option (--output=<file> writes a file)
  if (range && String(range).startsWith('-')) throw new Error(`not a git range: ${range}`);
  if (range) {
    files = splitFiles(git.diffRaw(root, [...ARGS, range]));
    full = git.diffRaw(root, [range]).length;
  } else {
    files = splitFiles(git.diffRaw(root, [...ARGS, base]));
    full = git.diffRaw(root, [base]).length;
    for (const f of git.untracked(root)) {
      const d = git.diffRaw(root, ['-U2', '--no-index', '--', '/dev/null', f]);
      full += d.length;
      files.push(...splitFiles(d).map((x) => ({ ...x, path: f, isNew: true })));
    }
  }
  const hidden = files.filter((f) => NOISE.test(f.path));
  const shown = files.filter((f) => !NOISE.test(f.path));
  const add = files.reduce((t, f) => t + f.add, 0), del = files.reduce((t, f) => t + f.del, 0);
  const budget = Number(maxTotalChars) > 0 ? Number(maxTotalChars) : Infinity;
  const head = [`${files.length} file${files.length === 1 ? '' : 's'} changed, +${add} -${del}${range ? ` (${range})` : ` (working tree vs ${base}${files.some((f) => f.isNew) ? ', new files included' : ''})`}`];
  // with a budget, the file list gets at most half of it: a 40-file change must not overflow on names alone
  let listed = 0;
  for (const f of shown) {
    const line = `  ${f.isNew ? 'A' : 'M'} ${f.path}  +${f.add} -${f.del}`;
    if (head.join('\n').length + line.length + 1 > budget / 2) { head.push(`  … and ${shown.length - listed} more files`); break; }
    head.push(line); listed++;
  }
  if (hidden.length) head.push(`  hidden (generated/lockfiles): ${budget === Infinity ? hidden.map((f) => `${f.path} +${f.add} -${f.del}`).join(', ') : `${hidden.length} file${hidden.length === 1 ? '' : 's'}`}`);
  const headText = `${head.join('\n')}\n\n`;
  const footer = (n) => `\n… ${n} more file(s) omitted to fit ${budget} char budget (git diff --stat lists them all)\n`;
  const room = budget - headText.length - footer(shown.length).length; // the footer always fits
  const out = [];
  let bodyLen = 0;
  const omitted = [];
  for (let i = 0; i < shown.length; i++) {
    const f = shown[i];
    let chunk;
    if (f.binary) {
      chunk = `diff --git ${f.path} (binary file changed)\n`;
    } else {
      const lines = f.chunk.replace(/\n$/, '').split('\n');
      chunk = lines.length > maxFileLines
        ? lines.slice(0, maxFileLines).join('\n') + `\n… ${lines.length - maxFileLines} more lines in ${f.path} (git diff -- ${f.path})\n`
        : lines.join('\n') + '\n';
    }
    if (bodyLen + chunk.length > room) {
      // the first file is cut rather than dropped, so the budget never shows no code at all
      const note = `\n… [cut to fit ${budget} chars; full: git diff -- ${f.path}]\n`;
      if (i === 0 && room - note.length >= 80) out.push(chunk.slice(0, room - note.length) + note), omitted.push(...shown.slice(1));
      else omitted.push(...shown.slice(i));
      break;
    }
    out.push(chunk);
    bodyLen += chunk.length;
  }
  if (omitted.length) out.push(footer(omitted.length));
  const text = `${headText}${out.join('')}`;
  return { text, files: files.length, hidden: hidden.map((f) => f.path), omitted: omitted.map((f) => f.path), chars: text.length, fullChars: full, empty: !files.length };
}
