import { useEffect, useRef, useState } from "react";
import { assetUrl } from "../app-platform.js";

interface SamplePlayer {
  playing: boolean;
  play: (path: string) => void;
  stop: () => void;
}

export function useSamplePlayer(): SamplePlayer {
  const clip = useRef<HTMLAudioElement | undefined>(undefined);
  const [playing, setPlaying] = useState(false);

  useEffect(() => () => clip.current?.pause(), []);

  const stop = () => {
    clip.current?.pause();
    clip.current = undefined;
    setPlaying(false);
  };

  const play = (path: string) => {
    clip.current?.pause();
    const audio = new Audio(assetUrl(path));
    clip.current = audio;

    const over = () => {
      if (clip.current !== audio) return;
      clip.current = undefined;
      setPlaying(false);
    };

    audio.addEventListener("ended", over);
    audio.addEventListener("error", over);
    setPlaying(true);
    audio.play().catch(over);
  };

  return { playing, play, stop };
}
