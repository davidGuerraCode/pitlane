import { access, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { saveEdits } from "../src/edits.ts";
import { diff, listSnapshots, restore, snapshot } from "../src/history.ts";
import { readState, writeState } from "../src/state.ts";
import { emptyProject } from "./helpers/fixture.ts";

const edits = {
  removed: [{ start: 1, end: 2 }],
  restored: [],
  captionText: [],
  reframe: { offsetX: 0 },
  storyRanges: null,
};

describe("decision snapshots", () => {
  it("restores edits and project settings changed after the snapshot", async () => {
    // Agent card "Deshacer": the agent changed edits.json and the music balance.
    const { dir } = await emptyProject();
    const id = await snapshot(dir, "agent");
    await saveEdits(dir, edits);
    await writeState(dir, { ...(await readState(dir)), musicBalanceDb: 6 });
    expect((await diff(dir, id)).sort()).toEqual(["edits.json", "project.yaml#musicBalanceDb"]);
    await restore(dir, id);
    expect(await diff(dir, id)).toEqual([]);
    expect((await readState(dir)).musicBalanceDb).toBeNull();
    await expect(access(join(dir, "02_work", "edits.json"))).rejects.toThrow();
  });

  it("keeps stage state and media untouched on restore", async () => {
    const { dir } = await emptyProject();
    const id = await snapshot(dir, "v1");
    await writeFile(join(dir, "02_work", "proxy.mp4"), "video");
    const st = await readState(dir);
    st.stages.ingest!.status = "done";
    await writeState(dir, st);
    await restore(dir, id);
    await expect(access(join(dir, "02_work", "proxy.mp4"))).resolves.toBeUndefined();
    expect((await readState(dir)).stages.ingest!.status).toBe("done");
    expect((await listSnapshots(dir)).map((s) => s.label)).toEqual(["v1"]);
  });

  it("keeps stage outputs produced after the snapshot (Deshacer during the first processing)", async () => {
    // Deleting a transcript.json made since the snapshot would force a re-transcription of the whole clip.
    const { dir } = await emptyProject();
    const id = await snapshot(dir, "agent");
    await writeFile(join(dir, "02_work", "transcript.json"), "{}");
    await saveEdits(dir, edits);
    expect(await diff(dir, id)).toEqual(["edits.json"]);
    await restore(dir, id);
    await expect(access(join(dir, "02_work", "transcript.json"))).resolves.toBeUndefined();
  });

  it("refuses snapshot ids that point outside the history folder", async () => {
    const { dir } = await emptyProject();
    await expect(restore(dir, "../../01_raw")).rejects.toThrow(/snapshot/);
  });
});
