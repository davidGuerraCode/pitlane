import { z } from "zod";

/** Ordered stage names. Single source for project.yaml keys and the runner. */
export const STAGE_NAMES = [
  "ingest",
  "transcribe",
  "highlights",
  "cut-silences",
  "reframe",
  "color",
  "captions",
  "audio",
  "preview",
  "render",
] as const;
export type StageName = (typeof STAGE_NAMES)[number];

export const CameraSchema = z.enum(["iphone15pro-applelog", "dji-action4-dlogm", "unknown"]);
export type Camera = z.infer<typeof CameraSchema>;

export const MediaSchema = z.object({
  source: z.string(),
  proxy: z.string(),
  audioWav: z.string(),
  thumbnail: z.string(),
  camera: CameraSchema,
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  fps: z.number().positive(),
  vfr: z.boolean(),
  /** Bits per channel of the video (8 = consumer/graded, ≥10 = log/HDR capable). */
  bitDepth: z.number().int().positive().default(8),
  /** ffprobe color_transfer, e.g. "bt709", "arib-std-b67" (HLG), "smpte2084" (PQ); absent in older media.json. */
  transfer: z.string().optional(),
  durationSec: z.number().positive(),
  videoCodec: z.string(),
});
export type Media = z.infer<typeof MediaSchema>;

export const WordSchema = z.object({
  text: z.string(),
  start: z.number().nonnegative(),
  end: z.number().nonnegative(),
  probability: z.number(),
});
export type Word = z.infer<typeof WordSchema>;

export const TranscriptSchema = z.object({
  language: z.enum(["es", "en"]),
  model: z.string(),
  words: z.array(WordSchema),
  /** Segments the worker discarded as Whisper hallucinations (e.g. "¡Suscríbete al canal!" over engine noise). */
  dropped: z
    .array(
      z.object({
        text: z.string(),
        start: z.number(),
        end: z.number(),
        reason: z.enum(["known-phrase", "repeated"]),
      }),
    )
    .default([]),
});
export type Transcript = z.infer<typeof TranscriptSchema>;

export const RangeSchema = z
  .object({ start: z.number().nonnegative(), end: z.number().nonnegative() })
  .refine((r) => r.end > r.start, { message: "range end must be greater than start" });
export type Range = z.infer<typeof RangeSchema>;

/** Ranges in source order that do not overlap (what the compose select filter can play). */
export const SortedRangesSchema = z.array(RangeSchema).superRefine((ranges, ctx) => {
  for (let i = 1; i < ranges.length; i++) {
    if (ranges[i]!.start < ranges[i - 1]!.end) {
      ctx.addIssue({
        code: "custom",
        message: `ranges must be sorted and non-overlapping (index ${i})`,
        path: [i],
      });
    }
  }
});

export const CutsSchema = z.object({
  keep: SortedRangesSchema,
  removed: z.array(z.object({ range: RangeSchema, reason: z.enum(["silence", "filler", "retake", "manual"]) })),
  outputDurationSec: z.number().nonnegative(),
  /** Loud stretches with no transcribed words that were kept as a safeguard (Whisper may have missed speech). */
  untranscribed: z.array(RangeSchema).default([]),
});
export type Cuts = z.infer<typeof CutsSchema>;

export const GradeSchema = z.object({
  camera: CameraSchema,
  technicalLut: z.string().nullable(),
  creativeLut: z.string().nullable(),
  /** The technical LUT converts HDR to SDR: tag the result Rec.709 so the encode and players treat it as SDR. */
  toSdr: z.boolean().default(false),
});
export type Grade = z.infer<typeof GradeSchema>;

export const CaptionStyleSchema = z.object({
  fontFamily: z.string(),
  fontFile: z.string(),
  fontSize: z.number().positive(),
  color: z.string(),
  highlightColor: z.string(),
  strokeColor: z.string(),
  strokeWidth: z.number().nonnegative(),
  bottomOffset: z.number().nonnegative(),
  combineWithinMs: z.number().nonnegative(),
});
export type CaptionStyle = z.infer<typeof CaptionStyleSchema>;

/** Manual decisions (UI or agent) layered on top of the automatic stages; survive re-runs. */
export const EditsSchema = z.object({
  /** Source-time spans to cut. */
  removed: z.array(RangeSchema).default([]),
  /** Source-time spans to keep even if the automatic cut removed them. */
  restored: z.array(RangeSchema).default([]),
  /** Caption text overrides keyed by the source start (ms) of the caption's word: survives later cuts. */
  captionText: z.array(z.object({ sourceMs: z.number().int().nonnegative(), text: z.string() })).default([]),
  /** Manual horizontal shift of the 9:16 crop, as a fraction of the source width. */
  reframe: z.object({ offsetX: z.number().min(-0.5).max(0.5) }).default({ offsetX: 0 }),
  /** An applied story: the reel keeps only these source spans. */
  storyRanges: SortedRangesSchema.nullable().default(null),
});
export type Edits = z.infer<typeof EditsSchema>;

export const CaptionSchema = z.object({
  text: z.string(),
  startMs: z.number().nonnegative(),
  endMs: z.number().nonnegative(),
  timestampMs: z.number().nonnegative(),
  confidence: z.number(),
  highlight: z.boolean(),
});
export type Caption = z.infer<typeof CaptionSchema>;

export const CaptionsSchema = z.object({
  style: CaptionStyleSchema,
  captions: z.array(CaptionSchema),
});
export type Captions = z.infer<typeof CaptionsSchema>;

export const AudioPlanSchema = z.object({
  music: z.object({ file: z.string(), gainDb: z.number() }).nullable(),
  duck: z.object({
    threshold: z.number().positive(),
    ratio: z.number().positive(),
    attackMs: z.number().positive(),
    releaseMs: z.number().positive(),
  }),
  targetLufs: z.number().default(-14),
  truePeakDb: z.number().default(-1.5),
  /** duck: music sits under a voice (reel-hablado). balance: music and ride audio at equal loudness (rodada-con-musica). */
  mix: z.enum(["duck", "balance"]).default("duck"),
  /** Low-cut + FFT denoise on the clip audio. */
  wind: z.enum(["off", "low", "high"]).default("low"),
  /** balance mix only: music loudness relative to the ride audio, in dB. */
  musicBalanceDb: z.number().default(0),
});
export type AudioPlan = z.infer<typeof AudioPlanSchema>;

/** Per-second analysis of the source (pitlane-signals). All series are 0..1, one value per second. */
export const SignalsSchema = z.object({
  fps: z.literal(1),
  durationSec: z.number().positive(),
  /** Scene-cut times in seconds. */
  scenes: z.array(z.number().nonnegative()),
  motion: z.array(z.number().min(0).max(1)),
  energy: z.array(z.number().min(0).max(1)),
});
export type Signals = z.infer<typeof SignalsSchema>;

export const CandidateSchema = z.object({
  id: z.string(),
  start: z.number().nonnegative(),
  end: z.number().nonnegative(),
  score: z.number().min(0).max(1),
  reasons: z.array(z.string()),
});
export type Candidate = z.infer<typeof CandidateSchema>;

export const CandidatesSchema = z.object({ candidates: z.array(CandidateSchema) });
export type Candidates = z.infer<typeof CandidatesSchema>;

export const HighlightsSchema = z.object({
  picks: z
    .array(
      z.object({
        candidateId: z.string(),
        start: z.number().nonnegative(),
        end: z.number().nonnegative(),
        /** Words for the first 3 s. */
        hook: z.string().trim().min(1).max(90),
        title: z.string().trim().min(1).max(60),
      }),
    )
    .min(1)
    .max(5),
  approved: z.boolean(),
});
export type Highlights = z.infer<typeof HighlightsSchema>;

export const StoryRoleSchema = z.enum(["gancho", "inicio", "desarrollo", "climax", "cierre"]);

export const StorySchema = z.object({
  title: z.string().trim().min(1).max(60),
  logline: z.string().trim().min(1).max(140),
  beats: z
    .array(
      z.object({
        role: StoryRoleSchema,
        start: z.number().nonnegative(),
        end: z.number().nonnegative(),
        onScreenText: z.string().max(60),
        /** Voice-over line to record later. */
        narration: z.string().nullable(),
      }),
    )
    .min(3)
    .max(8),
  approved: z.boolean(),
});
export type Story = z.infer<typeof StorySchema>;

export const FaceTrackSchema = z.object({
  fps: z.number().positive(),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  samples: z.array(
    z.object({
      t: z.number().nonnegative(),
      /** Normalized to 0..1 of the frame. */
      boxes: z.array(z.object({ x: z.number(), y: z.number(), w: z.number(), h: z.number(), score: z.number() })),
    }),
  ),
});
export type FaceTrack = z.infer<typeof FaceTrackSchema>;

export const ReframeSchema = z.object({
  mode: z.enum(["face", "center"]),
  /** Crop center x as a fraction of the source width, at source time t. */
  keyframes: z.array(z.object({ t: z.number().nonnegative(), x: z.number().min(0).max(1) })),
});
export type Reframe = z.infer<typeof ReframeSchema>;

const hashtags = (max: number) => z.array(z.string().regex(/^[^\s#]+$/, "hashtag sin # ni espacios")).max(max);

export const CopySchema = z.object({
  instagram: z.object({ caption: z.string().max(2200), hashtags: hashtags(30) }),
  tiktok: z.object({ caption: z.string().max(2200), hashtags: hashtags(30) }),
  youtube: z.object({
    title: z.string().min(1).max(100),
    description: z.string().max(5000),
    tags: z.array(z.string()),
  }),
});
export type Copy = z.infer<typeof CopySchema>;

export const ClipInfoSchema = z.object({
  parentId: z.string().min(1),
  kind: z.enum(["momento", "historia"]),
  ranges: SortedRangesSchema.min(1),
  hook: z.string(),
  title: z.string(),
});
export type ClipInfo = z.infer<typeof ClipInfoSchema>;

export const StageStatusSchema = z.enum(["pending", "running", "done", "approved", "failed", "skipped"]);
export type StageStatus = z.infer<typeof StageStatusSchema>;

export const StageStateSchema = z.object({
  status: StageStatusSchema,
  inputHash: z.string().nullable(),
  outputs: z.array(z.string()),
  updatedAt: z.string().nullable(),
  error: z.string().nullable(),
  attempts: z.number().int().nonnegative(),
  /** Why the stage did not apply to this project (status "skipped"). */
  skipReason: z.string().nullable().default(null),
});
export type StageState = z.infer<typeof StageStateSchema>;

export const ProjectStateSchema = z.object({
  title: z.string(),
  preset: z.string(),
  /** Spoken language of the footage; drives transcription and fillers. */
  language: z.enum(["es", "en"]).default("es"),
  /** Wind-noise reduction on the clip audio. */
  wind: z.enum(["off", "low", "high"]).default("low"),
  /** Music over ride audio in dB (rodada-con-musica); null = brand default. */
  musicBalanceDb: z.number().nullable().default(null),
  /** Background music on/off; null = the preset's default (rides yes, talking reels no). */
  music: z.boolean().nullable().default(null),
  createdAt: z.string(),
  stages: z.record(z.string(), StageStateSchema),
  review: z
    .object({
      version: z.number().int().positive(),
      file: z.string(),
      inputHash: z.string(),
      approved: z.boolean(),
      /** Decision snapshot this preview was made from ("volver a vN"). */
      snapshot: z.string().nullable().default(null),
    })
    .nullable(),
  /** Claude Code session of the project's agent chat, resumed on the next turn. */
  agentSessionId: z.string().nullable().default(null),
  /** Set when this project is a clip of a longer parent project. */
  clip: ClipInfoSchema.nullable().default(null),
});
export type ProjectState = z.infer<typeof ProjectStateSchema>;

export const BrandSchema = z.object({
  name: z.string(),
  vocabulary: z.array(z.string()),
  fillers: z.array(z.string()),
  captionStyle: z.string(),
  creativeLut: z.string().nullable(),
  cameras: z.array(
    z.object({
      id: CameraSchema,
      match: z.record(z.string(), z.string()),
      technicalLut: z.string(),
    }),
  ),
  music: z.object({ default: z.string().nullable(), gainDb: z.number(), balanceDb: z.number().default(0) }),
  loudness: z.object({ targetLufs: z.number(), truePeakDb: z.number() }),
});
export type Brand = z.infer<typeof BrandSchema>;
