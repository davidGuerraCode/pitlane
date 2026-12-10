import { spawn } from "node:child_process";
import { appendFile } from "node:fs/promises";

export class ExecError extends Error {
  readonly code: number | null;
  readonly stderrTail: string;
  constructor(cmd: string, code: number | null, stderrTail: string) {
    super(`${cmd} exited with code ${code}\n${stderrTail}`);
    this.name = "ExecError";
    this.code = code;
    this.stderrTail = stderrTail;
  }
}

function quote(a: string): string {
  return /^[\w@%+=:,./-]+$/.test(a) ? a : `'${a.replace(/'/g, `'\\''`)}'`;
}

/** Run a command without a shell. Logs the command line and stderr to `log`. */
export async function run(
  cmd: string,
  args: string[],
  opts: { log: string; cwd?: string; env?: NodeJS.ProcessEnv },
): Promise<{ stdout: string }> {
  await appendFile(opts.log, `$ ${[cmd, ...args].map(quote).join(" ")}\n`);
  return new Promise((ok, fail) => {
    const child = spawn(cmd, args, { cwd: opts.cwd, env: opts.env ?? process.env });
    const out: Buffer[] = [];
    const err: Buffer[] = [];
    child.stdout.on("data", (d: Buffer) => out.push(d));
    child.stderr.on("data", (d: Buffer) => err.push(d));
    child.on("error", fail);
    child.on("close", async (code) => {
      const stderr = Buffer.concat(err).toString("utf8");
      await appendFile(opts.log, stderr.endsWith("\n") || stderr === "" ? stderr : `${stderr}\n`);
      if (code === 0) ok({ stdout: Buffer.concat(out).toString("utf8") });
      else fail(new ExecError(cmd, code, stderr.trimEnd().split("\n").slice(-20).join("\n")));
    });
  });
}

export async function ffprobe(file: string, log: string): Promise<unknown> {
  const { stdout } = await run(
    "ffprobe",
    ["-v", "error", "-print_format", "json", "-show_streams", "-show_format", file],
    { log },
  );
  return JSON.parse(stdout);
}
