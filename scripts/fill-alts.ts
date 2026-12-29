/**
 * Draft alt text for the pictures in notes that have none, with a vision model.
 *
 * Usage:
 *   bun run alts             write a description into every `![](…)` in src/posts/
 *   bun run alts --dry-run   print the descriptions, change nothing
 *   bun run alts --check     only list them; exit 1 if there are any (no model call)
 *   bun run alts src/posts/x.md   only these notes
 *
 * Run it before committing a note, then read the diff: the model drafts, you
 * correct (what the picture is for is often only in your head). Pictures that
 * already have alt text are never touched. The model and its variables are in
 * src/lib/ai/alt.ts (Workers AI's free allowance is plenty); Bun reads .env.
 */
import { readdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join, relative, resolve } from "node:path";
import { altModelName, draftAlt } from "@/lib/ai/alt";
import {
  cleanAlt,
  findMissingAlts,
  findPictures,
  isRemote,
  noteTitle,
  withAlt,
} from "./alt-scan.ts";

const POSTS = resolve(import.meta.dirname, "../src/posts");
const ROOT = resolve(import.meta.dirname, "..");
const MARKDOWN = /\.mdx?$/;

const args = process.argv.slice(2);
const check = args.includes("--check");
const dryRun = args.includes("--dry-run");
const only = args.filter((arg) => !arg.startsWith("--"));

const allNotes = (await readdir(POSTS))
  .filter((name) => MARKDOWN.test(name))
  .sort()
  .map((name) => join(POSTS, name));
const notes = only.length > 0 ? only.map((path) => resolve(path)) : allNotes;

/** Every note (for style examples) plus the ones asked for. */
const sources = new Map(
  await Promise.all(
    [...new Set([...allNotes, ...notes])].map(
      async (path) => [path, await readFile(path, "utf8")] as const
    )
  )
);

/** Alt text already written, from the note itself first, as style examples. */
const examplesFor = (path: string) => {
  const own = findPictures(sources.get(path) ?? "").map((p) => p.alt.trim());
  const others = [...sources.entries()]
    .filter(([other]) => other !== path)
    .flatMap(([, markdown]) => findPictures(markdown).map((p) => p.alt.trim()));
  return [...new Set([...own, ...others])].filter(Boolean);
};

const missing = notes.flatMap((path) =>
  findMissingAlts(sources.get(path) ?? "").map((picture) => ({
    ...picture,
    path,
  }))
);

const where = (picture: { line: number; path: string }) =>
  `${relative(ROOT, picture.path)}:${picture.line}`;

if (missing.length === 0) {
  console.log("✓ 每张图都有替代文字");
  process.exit(0);
}

if (check) {
  for (const picture of missing) {
    console.log(`✗ ${where(picture)}  ${picture.markup}`);
  }
  console.log(`\n${missing.length} 张图没有替代文字：bun run alts 起草`);
  process.exit(1);
}

const model = altModelName();
if (!model) {
  console.error(
    "没有配置看图模型：在 .env 里设置 CLOUDFLARE_ACCOUNT_ID 和 CLOUDFLARE_AI_API_KEY（或 OPENROUTER_API_KEY）"
  );
  process.exit(1);
}
console.log(`用 ${model} 为 ${missing.length} 张图起草替代文字…\n`);

let written = 0;
let failed = 0;
let tokens = 0;
for (const picture of missing) {
  if (isRemote(picture.src)) {
    console.log(`- ${where(picture)}  跳过外链图片 ${picture.src}`);
    continue;
  }
  const file = resolve(dirname(picture.path), decodeURI(picture.src));
  try {
    const markdown = sources.get(picture.path) ?? "";
    // biome-ignore lint/performance/noAwaitInLoops: one picture at a time keeps the writes to a note in order and the free allowance gentle
    const result = await draftAlt({
      context: picture.context,
      examples: examplesFor(picture.path),
      image: await readFile(file),
      title: noteTitle(markdown),
    });
    tokens += result.tokens ?? 0;
    const alt = cleanAlt(result.text);
    if (!alt) {
      throw new Error("模型没有给出文字");
    }
    console.log(`✓ ${where(picture)}  ${alt}`);
    if (!dryRun) {
      const next = withAlt(markdown, picture, alt);
      sources.set(picture.path, next);
      await writeFile(picture.path, next);
    }
    written += 1;
  } catch (error) {
    failed += 1;
    const reason = error instanceof Error ? error.message : String(error);
    console.error(`✗ ${where(picture)}  ${picture.src}：${reason}`);
  }
}

const verb = dryRun ? "起草了" : "写入了";
console.log(
  `\n${verb} ${written} 条替代文字${failed ? `，${failed} 张失败` : ""}（共 ${tokens} tokens）。`
);
if (!dryRun && written > 0) {
  console.log("看一遍 git diff，改掉不准确的描述再提交。");
}
process.exit(failed > 0 ? 1 : 0);
