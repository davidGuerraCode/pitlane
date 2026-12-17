import type {
  AudioPlan,
  Brand,
  Candidates,
  CaptionStyle,
  Captions,
  ClipInfo,
  Copy,
  Cuts,
  Edits,
  Grade,
  Highlights,
  Media,
  ProjectState,
  Range,
  Reframe,
  RunnerEvent,
  StageView,
  Story,
  Transcript,
} from "@pitlane/pipeline";
import { useCallback, useEffect, useState } from "react";

export type ProjectSummary = {
  id: string;
  title: string;
  preset: string;
  createdAt: string;
  clip: ClipInfo | null;
  /** False for a project that is only an idea (nothing in 01_raw yet). */
  hasVideo: boolean;
};
export type ProjectView = {
  id: string;
  state: ProjectState;
  status: StageView[];
  media: Media | null;
  transcript: Transcript | null;
  cuts: Cuts | null;
  captions: Captions | null;
  grade: Grade | null;
  audio: AudioPlan | null;
  edits: Edits | null;
  reframe: Reframe | null;
  /** What the preview plays (cut timeline, or a clip's ranges / applied story when cuts are skipped). */
  keep: Range[] | null;
};
export type ResultCard = {
  id: string;
  snapshotId: string;
  summary: string;
  changed: string[];
  run: "ok" | "failed" | "none";
  error: string | null;
  status: "pending" | "approved" | "undone";
};
export type AgentEvent =
  | { type: "text"; text: string }
  | { type: "tool"; name: string; input: unknown }
  | { type: "card"; card: ResultCard }
  | { type: "error"; message: string };
export type JobState = "queued" | "running" | "idle";
export type Settings = Partial<Pick<ProjectState, "preset" | "language" | "wind" | "musicBalanceDb" | "music">>;
export type RunRequest = { only?: string; from?: string; force?: boolean };

async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(path, {
    method,
    headers: body === undefined ? {} : { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(data.error ?? `${method} ${path}: ${res.status}`);
  return data;
}

const p = (id: string) => `/api/projects/${encodeURIComponent(id)}`;
/** URL of a file inside the project, from the absolute path the pipeline recorded. */
/** URL of a workspace file. A clip's media lives in its parent project, so the owner comes from the path. */
export function fileUrl(id: string, abs: string): string {
  const own = abs.lastIndexOf(`/projects/${id}/`);
  const at = own >= 0 ? own : abs.lastIndexOf("/projects/");
  const [owner = id, ...rest] = abs.slice(at + "/projects/".length).split("/");
  return `/files/${encodeURIComponent(owner)}/${rest.map(encodeURIComponent).join("/")}`;
}

export const getProjects = () => call<ProjectSummary[]>("GET", "/api/projects");
export const createProject = (title: string, preset: string, language = "es") =>
  call<{ id: string }>("POST", "/api/projects", { title, preset, language });
export const importClip = (id: string, path: string, mode: "copy" | "link" = "copy") =>
  call<{ file: string }>("POST", `${p(id)}/import`, { path, mode });
export const getProject = (id: string) => call<ProjectView>("GET", p(id));
export const run = (id: string, req: RunRequest = {}) => call("POST", `${p(id)}/run`, req);
export const patchSettings = (id: string, s: Settings) => call("PATCH", `${p(id)}/settings`, s);
export const putEdits = (id: string, e: Edits) => call("PUT", `${p(id)}/edits`, e);
export const approve = (id: string) => call("POST", `${p(id)}/approve`);
export const render = (id: string) => call("POST", `${p(id)}/render`);
export const openFolder = (id: string) => call("POST", `${p(id)}/open`);
export const restoreSnapshot = (id: string, snapshotId: string) => call("POST", `${p(id)}/restore`, { snapshotId });
export const sendAgent = (id: string, message: string) => call("POST", `${p(id)}/agent`, { message });
export const getCards = (id: string) => call<ResultCard[]>("GET", `${p(id)}/cards`);
export const undoCard = (id: string, cardId: string) => call<ResultCard>("POST", `${p(id)}/cards/${cardId}/undo`);
export const approveCard = (id: string, cardId: string) => call<ResultCard>("POST", `${p(id)}/cards/${cardId}/approve`);

type Created = { created: string | null; existing: string | null };
export type IdeaName = "brief" | "guion" | "shotlist";
export type Idea = Record<IdeaName, string | null>;

export const getHighlights = (id: string) =>
  call<{ candidates: Candidates | null; highlights: Highlights | null }>("GET", `${p(id)}/highlights`);
export const putHighlights = (id: string, h: Highlights) => call<Highlights>("PUT", `${p(id)}/highlights`, h);
export const pickHighlights = (id: string) => call("POST", `${p(id)}/highlights/pick`);
export const fallbackHighlights = (id: string) => call<Highlights>("POST", `${p(id)}/highlights/fallback`);
export const createClips = (id: string) => call<{ created: string[]; existing: string[] }>("POST", `${p(id)}/clips`);

export const getStory = (id: string) => call<{ story: Story | null; footage: Range[] | null }>("GET", `${p(id)}/story`);
export const putStory = (id: string, s: Story) => call<Story>("PUT", `${p(id)}/story`, s);
export const suggestStory = (id: string) => call("POST", `${p(id)}/story/suggest`);
export const applyStory = (id: string) => call("POST", `${p(id)}/story/apply`);
export const removeStory = (id: string) => call("DELETE", `${p(id)}/story/apply`);
export const createStoryReel = (id: string) => call<Created>("POST", `${p(id)}/story/clip`);

export const getIdea = (id: string) => call<Idea>("GET", `${p(id)}/idea`);
export const putIdea = (id: string, name: IdeaName, markdown: string) =>
  call("PUT", `${p(id)}/idea/${name}`, { markdown });
export const ideaTask = (id: string, action: "script" | "shotlist") => call("POST", `${p(id)}/idea/${action}`);

export const getCopy = (id: string) => call<Copy | null>("GET", `${p(id)}/copy`);
export const putCopy = (id: string, c: Copy) => call<Copy>("PUT", `${p(id)}/copy`, c);
export const generateCopy = (id: string) => call("POST", `${p(id)}/copy/generate`);

/** Live project: refetches after every stage result and when a job ends. */
export function useProject(id: string) {
  const [project, setProject] = useState<ProjectView | null>(null);
  const [job, setJob] = useState<JobState>("idle");
  const [runner, setRunner] = useState<RunnerEvent[]>([]);
  const [agent, setAgent] = useState<AgentEvent[]>([]);
  const [error, setError] = useState<string | null>(null);
  const refresh = useCallback(() => {
    getProject(id).then(setProject, (e: Error) => setError(e.message));
  }, [id]);

  useEffect(() => {
    refresh();
    const es = new EventSource(`${p(id)}/events`);
    es.addEventListener("runner", (m) => {
      const e = JSON.parse(m.data) as RunnerEvent;
      setRunner((r) => [...r.slice(-200), e]);
      if (e.type === "done" || e.type === "skip" || e.type === "fail" || e.type === "start") refresh();
    });
    es.addEventListener("job", (m) => {
      const { state } = JSON.parse(m.data) as { state: JobState };
      setJob(state);
      if (state === "idle") refresh();
    });
    es.addEventListener("agent", (m) => setAgent((a) => [...a, JSON.parse(m.data) as AgentEvent]));
    return () => es.close();
  }, [id, refresh]);

  return { project, job, runner, agent, error, refresh };
}

export type BrandView = {
  brand: Brand;
  captionStyle: CaptionStyle;
  files: { luts: string[]; music: string[]; fonts: string[] };
};
export type BrandPatch = Partial<Pick<Brand, "vocabulary" | "fillers" | "creativeLut">> & {
  music?: Partial<Brand["music"]>;
};
export const getBrand = () => call<BrandView>("GET", "/api/brand");
export const patchBrand = (b: BrandPatch) => call("PATCH", "/api/brand", b);
export const patchCaptionStyle = (s: Partial<CaptionStyle>) => call("PATCH", "/api/brand/caption-style", s);
export const addBrandFile = (kind: "lut" | "music" | "font", path: string) =>
  call<{ file: string }>("POST", "/api/brand/files", { kind, path });
