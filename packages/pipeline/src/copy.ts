import { readdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { parentOf } from "./clips.ts";
import { readJsonIfExists } from "./io.ts";
import { type Copy, CopySchema, EditsSchema, StorySchema } from "./schemas.ts";
import { readState } from "./state.ts";
import { storyMarkdown } from "./story.ts";
import { projectPaths } from "./workspace.ts";

const tags = (hashtags: string[]) => hashtags.map((h) => `#${h}`).join(" ");

/** 05_final/copy.md: ready-to-paste text per network. */
export function copyMarkdown(copy: Copy): string {
  const { instagram, tiktok, youtube } = copy;
  const description = youtube.description.includes("#Shorts")
    ? youtube.description
    : `${youtube.description} #Shorts`.trim();
  return [
    "## Instagram Reels",
    [instagram.caption, tags(instagram.hashtags)].filter(Boolean).join("\n\n"),
    "## TikTok",
    [tiktok.caption, tags(tiktok.hashtags)].filter(Boolean).join("\n\n"),
    "## YouTube Shorts",
    `**Título:** ${youtube.title}`,
    description,
    ...(youtube.tags.length ? [`**Etiquetas:** ${youtube.tags.join(", ")}`] : []),
  ]
    .join("\n\n")
    .concat("\n");
}

/** The story this project's reel tells: its own applied story, or a historia reel's parent story. */
async function storyFor(projectDir: string) {
  const work = projectPaths(projectDir).work;
  const edits = await readJsonIfExists(join(work, "edits.json"), EditsSchema);
  if (edits?.storyRanges) return readJsonIfExists(join(work, "story.json"), StorySchema);
  const { clip } = await readState(projectDir);
  const parent = clip?.kind === "historia" ? await parentOf(projectDir) : null;
  return parent ? readJsonIfExists(join(projectPaths(parent).work, "story.json"), StorySchema) : null;
}

/**
 * Text next to the final video: copy.md and historia.md. Written only once the final render exists, and cheap to
 * rewrite after an edit (the video is never re-encoded for text).
 */
export async function writeFinalTexts(projectDir: string): Promise<string[]> {
  const { final, work } = projectPaths(projectDir);
  const rendered = (await readdir(final).catch(() => [] as string[])).some((f) => f.endsWith(".mp4"));
  if (!rendered) return [];
  const written: string[] = [];
  const copy = await readJsonIfExists(join(work, "copy.json"), CopySchema);
  if (copy) {
    await writeFile(join(final, "copy.md"), copyMarkdown(copy));
    written.push(join(final, "copy.md"));
  }
  const story = await storyFor(projectDir);
  if (story) {
    await writeFile(join(final, "historia.md"), storyMarkdown(story));
    written.push(join(final, "historia.md"));
  }
  return written;
}
