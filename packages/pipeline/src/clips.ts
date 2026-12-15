import { access, symlink } from "node:fs/promises";
import { basename, join } from "node:path";
import { readJsonIfExists, sourceFile } from "./io.ts";
import { type ClipInfo, HighlightsSchema, type ProjectState, StorySchema } from "./schemas.ts";
import { readState } from "./state.ts";
import { createProjectDir, initialState, type Preset, projectPaths } from "./workspace.ts";

const exists = (p: string) =>
  access(p).then(
    () => true,
    () => false,
  );

/** The parent project of a clip, or null for a project that is not a clip. */
export async function parentOf(projectDir: string): Promise<string | null> {
  const { clip } = await readState(projectDir);
  return clip ? join(projectPaths(projectDir).workspaceRoot, "projects", clip.parentId) : null;
}

/**
 * A child project at `projects/<id>` playing `clip` of the parent's video: same preset and audio settings, raw
 * video symlinked (never copied). An existing project with that id is left untouched (returns false).
 */
async function createChild(workspace: string, parentDir: string, id: string, clip: ClipInfo): Promise<boolean> {
  const dir = join(workspace, "projects", id);
  if (await exists(dir)) return false;
  const parent = await readState(parentDir);
  const raw = await sourceFile(projectPaths(parentDir).raw);
  const state: ProjectState = {
    ...initialState(clip.title, parent.preset as Preset, parent.language),
    wind: parent.wind,
    musicBalanceDb: parent.musicBalanceDb,
    clip,
  };
  await createProjectDir(dir, state);
  await symlink(raw, join(dir, "01_raw", basename(raw)));
  return true;
}

/** One clip project per approved highlight pick: `<parent>-clip-<n>`. Re-running never duplicates or edits a clip. */
export async function createClips(
  workspace: string,
  parentDir: string,
): Promise<{ created: string[]; existing: string[] }> {
  const h = await readJsonIfExists(join(projectPaths(parentDir).work, "highlights.json"), HighlightsSchema);
  if (!h?.approved) throw new Error("aprueba los momentos antes de crear clips");
  const parentId = basename(parentDir);
  const created: string[] = [];
  const existing: string[] = [];
  for (const [i, p] of h.picks.entries()) {
    const id = `${parentId}-clip-${i + 1}`;
    const clip: ClipInfo = {
      parentId,
      kind: "momento",
      ranges: [{ start: p.start, end: p.end }],
      hook: p.hook,
      title: p.title,
    };
    ((await createChild(workspace, parentDir, id, clip)) ? created : existing).push(join(workspace, "projects", id));
  }
  return { created, existing };
}

/** "Crear reel historia": one `<parent>-historia` project whose ranges are the approved story's beats. */
export async function createStory(
  workspace: string,
  parentDir: string,
): Promise<{ created: string | null; existing: string | null }> {
  if ((await readState(parentDir)).clip) throw new Error("aplica la historia a este clip: un clip no crea otro reel");
  const story = await readJsonIfExists(join(projectPaths(parentDir).work, "story.json"), StorySchema);
  if (!story?.approved) throw new Error("aprueba la historia antes de crear el reel");
  const parentId = basename(parentDir);
  const id = `${parentId}-historia`;
  const dir = join(workspace, "projects", id);
  const gancho = story.beats.find((b) => b.role === "gancho")?.onScreenText;
  const clip: ClipInfo = {
    parentId,
    kind: "historia",
    ranges: story.beats.map((b) => ({ start: b.start, end: b.end })),
    hook: gancho || story.title,
    title: story.title,
  };
  return (await createChild(workspace, parentDir, id, clip))
    ? { created: dir, existing: null }
    : { created: null, existing: dir };
}
