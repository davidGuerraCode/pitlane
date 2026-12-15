#!/usr/bin/env node
// Stand-in for `claude -p --output-format stream-json`: applies scripted file writes (relative to cwd),
// records its argv, and prints the stream-json lines Pitlane parses.
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";

const script = JSON.parse(readFileSync(process.env.FAKE_CLAUDE_SCRIPT, "utf8"));
appendFileSync(process.env.FAKE_CLAUDE_ARGV, `${JSON.stringify(process.argv.slice(2))}\n`);
const out = (o) => process.stdout.write(`${JSON.stringify(o)}\n`);
const session_id = script.sessionId ?? "sess-1";
out({ type: "system", subtype: "init", session_id });
for (const w of script.writes ?? []) {
  writeFileSync(w.path, w.content);
  out({
    type: "assistant",
    session_id,
    message: { content: [{ type: "tool_use", name: "Write", input: { file_path: w.path } }] },
  });
}
out({ type: "assistant", session_id, message: { content: [{ type: "text", text: script.text ?? "Hecho." }] } });
out({ type: "result", subtype: "success", session_id, result: script.text ?? "Hecho." });
