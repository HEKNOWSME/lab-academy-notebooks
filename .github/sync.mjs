// Copies every public Lab Academy lesson from the site as a notebook: <course>/<lesson>.ipynb.
// It runs in the public notebooks repository (the one "Open in Colab" opens), by its GitHub Action.
// The site stays the only source: a lesson changed in Admin reaches this repository on the next run,
// and a lesson that is removed, locked or made members-only is removed here.
//   node sync.mjs [https://claudistack.vercel.app]
// Node 20+, no packages.
import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';

const SITE = (process.argv[2] ?? process.env.SITE ?? 'https://claudistack.vercel.app').replace(/\/$/, '');
const ROOT = process.cwd();
const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;

async function get(url, as = 'json') {
  for (let attempt = 1; ; attempt++) {
    const res = await fetch(url, { signal: AbortSignal.timeout(60_000) }).catch((error) => ({ ok: false, status: 0, error }));
    if (res.ok) return as === 'json' ? res.json() : res.text();
    // 403: locked or members only; 404: gone. Neither belongs here.
    if (res.status === 403 || res.status === 404) return null;
    if (attempt === 5) throw new Error(`${url}: ${res.status || res.error}`);
    await new Promise((r) => setTimeout(r, 10_000 * attempt));
  }
}

const courses = await get(`${SITE}/api/courses`);
if (!Array.isArray(courses)) throw new Error('The course list did not come back as a list; nothing changed.');

const kept = new Set();
const index = [];
for (const summary of courses) {
  if (!SLUG.test(summary.slug)) continue;
  const course = await get(`${SITE}/api/courses/${summary.slug}`);
  if (!course) continue;
  const rows = [];
  for (const m of course.modules) {
    if (m.locked || m.members) continue;
    for (const l of m.lessons) {
      if (!SLUG.test(l.slug)) continue;
      const ipynb = await get(`${SITE}/learn/${course.slug}/${l.slug}/notebook?format=ipynb`, 'text');
      if (!ipynb) continue;
      const file = path.join(course.slug, `${l.slug}.ipynb`);
      await mkdir(path.join(ROOT, course.slug), { recursive: true });
      const before = await readFile(path.join(ROOT, file), 'utf8').catch(() => null);
      if (before !== ipynb) await writeFile(path.join(ROOT, file), ipynb);
      kept.add(file.split(path.sep).join('/'));
      rows.push(`| [${l.title.replace(/\|/g, '\\|')}](${SITE}/learn/${course.slug}/${l.slug}) | [Open in Colab](https://colab.research.google.com/github/${process.env.GITHUB_REPOSITORY ?? 'OWNER/REPO'}/blob/main/${course.slug}/${l.slug}.ipynb) |`);
    }
  }
  if (rows.length) index.push(`## [${course.title}](${SITE}/learn/${course.slug})`, '', '| Lesson | Notebook |', '| --- | --- |', ...rows, '');
  console.log(`${course.slug}: ${rows.length} notebooks`);
}

// Lessons that left the site leave this repository too.
for (const dir of await readdir(ROOT, { withFileTypes: true })) {
  if (!dir.isDirectory() || !SLUG.test(dir.name)) continue;
  for (const f of await readdir(path.join(ROOT, dir.name))) {
    if (f.endsWith('.ipynb') && !kept.has(`${dir.name}/${f}`)) {
      await rm(path.join(ROOT, dir.name, f));
      console.log(`removed ${dir.name}/${f}`);
    }
  }
}

await writeFile(
  path.join(ROOT, 'README.md'),
  [
    '# Lab Academy notebooks',
    '',
    `Every public lesson of [Lab Academy](${SITE}/learn) as a Jupyter notebook, copied from the site each day.`,
    'Open one in Google Colab (free, nothing to install), Kaggle or Jupyter on your computer. Its second cell',
    'downloads the lesson\'s data, so there is nothing to upload. Each exercise has a tests cell: run it after your code.',
    '',
    `The lessons live on the site; this repository only mirrors them. Change a lesson on the site, not here.`,
    '',
    ...index,
  ].join('\n'),
);
console.log(`${kept.size} notebooks in all.`);
