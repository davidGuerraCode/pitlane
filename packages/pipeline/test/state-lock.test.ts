import { describe, expect, it } from "vitest";
import { readState, updateState } from "../src/state.ts";
import { emptyProject } from "./helpers/fixture.ts";

describe("updateState", () => {
  it("keeps every concurrent change to project.yaml (no lost updates, no corrupt file)", async () => {
    // The runner marks stages done while the UI saves settings and the agent saves its session id.
    const { dir } = await emptyProject();
    await Promise.all(
      Array.from({ length: 25 }, (_, i) =>
        updateState(dir, (s) => {
          s.stages[`s${i}`] = {
            status: "done",
            inputHash: null,
            outputs: [],
            updatedAt: null,
            error: null,
            attempts: 0,
            skipReason: null,
          };
        }),
      ),
    );
    const st = await readState(dir);
    expect(Object.keys(st.stages).filter((k) => /^s\d+$/.test(k))).toHaveLength(25);
  });
});
