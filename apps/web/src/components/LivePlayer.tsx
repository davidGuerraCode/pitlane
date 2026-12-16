import type { LivePreviewProps } from "@pitlane/render/player";
import { frameToSource, LivePreview, sourceToFrame, totalFrames } from "@pitlane/render/player";
import { Player, type PlayerRef } from "@remotion/player";
import { useEffect, useRef } from "react";
import { playhead } from "../playhead.ts";

/**
 * The Remotion player on the proxy. Its own module so it is code-split: Remotion is most of the bundle and is
 * only needed on a project's "En vivo" tab (PreviewPane loads it with React.lazy).
 * Publishes its position (source seconds) to the timelines and lets them seek it.
 */
export default function LivePlayer(props: LivePreviewProps) {
  const ref = useRef<PlayerRef>(null);
  const { keep, fps } = props;
  useEffect(() => {
    const player = ref.current;
    if (!player) return;
    const onFrame = (e: { detail: { frame: number } }) => playhead.set(frameToSource(keep, fps, e.detail.frame));
    player.addEventListener("frameupdate", onFrame);
    const stop = playhead.onSeek((sec) => player.seekTo(sourceToFrame(keep, fps, sec)));
    playhead.set(frameToSource(keep, fps, player.getCurrentFrame()));
    return () => {
      player.removeEventListener("frameupdate", onFrame);
      stop();
      playhead.set(null);
    };
  }, [keep, fps]);
  return (
    <Player
      ref={ref}
      component={LivePreview}
      inputProps={props}
      durationInFrames={totalFrames(props.keep, props.fps)}
      fps={props.fps}
      compositionWidth={1080}
      compositionHeight={1920}
      style={{ width: "100%", aspectRatio: "9 / 16" }}
      controls
      acknowledgeRemotionLicense
    />
  );
}
