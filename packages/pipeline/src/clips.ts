import { access, readdir, symlink } from "node:fs/promises";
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
    music: parent.music,
    clip,
  };
  await createProjectDir(dir, state);
  await symlink(raw, join(dir, "01_raw", basename(raw)));
  return true;
}

/**
 * One clip project per approved highlight pick: `<parent>-clip-<n>`. A pick whose range already has a clip maps to
 * it (never duplicated or edited); a new pick gets the next free number, so re-picking never loses new moments.
 */
export async function createClips(
  workspace: string,
  parentDir: string,
): Promise<{ created: string[]; existing: string[] }> {
  const h = await readJsonIfExists(join(projectPaths(parentDir).work, "highlights.json"), HighlightsSchema);
  if (!h?.approved) throw new Error("aprueba los momentos antes de crear clips");
  const parentId = basename(parentDir);
  const projects = join(workspace, "projects");
  const prefix = `${parentId}-clip-`;
  // Existing clips of this parent, by range.
  const byRange = new Map<string, string>();
  let next = 1;
  for (const name of await readdir(projects)) {
    if (!name.startsWith(prefix)) continue;
    next = Math.max(next, Number(name.slice(prefix.length)) + 1 || next);
    const { clip } = await readState(join(projects, name)).catch(() => ({ clip: null }));
    const r = clip?.ranges[0];
    if (clip?.parentId === parentId && r) byRange.set(`${r.start}-${r.end}`, join(projects, name));
  }
  const created: string[] = [];
  const existing: string[] = [];
  for (const p of h.picks) {
    const found = byRange.get(`${p.start}-${p.end}`);
    if (found) {
      existing.push(found);
      continue;
    }
    const id = `${prefix}${next++}`;
    const clip: ClipInfo = {
      parentId,
      kind: "momento",
      ranges: [{ start: p.start, end: p.end }],
      hook: p.hook,
      title: p.title,
    };
    await createChild(workspace, parentDir, id, clip);
    created.push(join(projects, id));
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
