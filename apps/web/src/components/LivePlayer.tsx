import type { LivePreviewProps } from "@pitlane/render/player";
import { LivePreview, totalFrames } from "@pitlane/render/player";
import { Player } from "@remotion/player";

/**
 * The Remotion player on the proxy. Its own module so it is code-split: Remotion is most of the bundle and is
 * only needed on a project's "En vivo" tab (PreviewPane loads it with React.lazy).
 */
export default function LivePlayer(props: LivePreviewProps) {
  return (
    <Player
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
