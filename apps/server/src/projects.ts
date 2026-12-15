import { access } from "node:fs/promises";
import { join } from "node:path";

const ID = /^[\w.-]+$/;

/** Project directory for an id from the URL, or null when it is not a project of this workspace. */
export async function projectDirOf(workspace: string, id: string): Promise<string | null> {
  if (!ID.test(id) || id.startsWith(".")) return null;
  const dir = join(workspace, "projects", id);
  return access(join(dir, "project.yaml")).then(
    () => dir,
    () => null,
  );
}
