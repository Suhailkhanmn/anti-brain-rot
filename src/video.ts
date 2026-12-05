type VideoMessage = { action: "ready" | "playing" | "playback-rate" | "error"; muted?: string; volume?: string; seconds?: string; rate?: string; code?: string; detail?: string };
type YouTubePlayer = { playVideo: () => void; pauseVideo: () => void; unMute: () => void; isMuted: () => boolean; getVolume: () => number; setVolume: (volume: number) => void; getPlayerState: () => number; getCurrentTime: () => number; getPlaybackRate: () => number; setPlaybackRate: (rate: number) => void };
type PlayerEvent = { target: YouTubePlayer };
type StateEvent = PlayerEvent & { data: number };
type PlayerOptions = { host: string; videoId: string; width: string; height: string; playerVars: Record<string, string | number>; events: { onReady: (event: PlayerEvent) => void; onStateChange: (event: StateEvent) => void; onPlaybackRateChange: (event: StateEvent) => void; onError: (event: StateEvent) => void } };
type VideoWindow = Window & { webkit: { messageHandlers: { video: { postMessage: (message: VideoMessage) => void } } }; YT?: { Player: new (id: string, options: PlayerOptions) => YouTubePlayer }; onYouTubeIframeAPIReady?: () => void; loopVideo?: { beginWork: () => void; resume: () => void; suspend: () => void } };
const videoWindow: VideoWindow = window as unknown as VideoWindow;
const videoId: string = "AwQSObT2VCo";
const playbackRate: number = 2;
let player: YouTubePlayer | null = null;
let visible: boolean = false;
let wantsPlayback: boolean = true;
let hostPausePending: boolean = false;
let initialization: ReturnType<typeof setTimeout> | null = null;

function notify(message: VideoMessage): void { videoWindow.webkit.messageHandlers.video.postMessage(message); }

function failed(detail: string, code: string): void {
  if (initialization !== null) clearTimeout(initialization);
  notify({ action: "error", detail, code });
}

videoWindow.loopVideo = {
  beginWork(): void { visible = true; wantsPlayback = true; player?.playVideo(); },
  resume(): void { visible = true; if (wantsPlayback) player?.playVideo(); },
  suspend(): void {
    visible = false;
    if (player && [1, 3].includes(player.getPlayerState())) { hostPausePending = true; player.pauseVideo(); }
  }
};

videoWindow.onYouTubeIframeAPIReady = (): void => {
  if (!videoWindow.YT) throw new Error("The YouTube player API did not load.");
  new videoWindow.YT.Player("player", {
    host: "https://www.youtube-nocookie.com", videoId, width: "100%", height: "100%",
    playerVars: { autoplay: 0, loop: 1, playlist: videoId, start: 30, playsinline: 1, rel: 0, fs: 0, disablekb: 1, origin: "https://com.suhail.interlude" },
    events: {
      onReady(event: PlayerEvent): void { if (initialization !== null) clearTimeout(initialization); player = event.target; player.setVolume(100); player.unMute(); player.setPlaybackRate(playbackRate); notify({ action: "ready" }); },
      onStateChange(event: StateEvent): void {
        if (event.data === 1) {
          if (!visible) { hostPausePending = true; event.target.pauseVideo(); return; }
          if (event.target.getPlaybackRate() !== playbackRate) event.target.setPlaybackRate(playbackRate);
          wantsPlayback = true;
          notify({ action: "playing", muted: String(event.target.isMuted()), volume: String(event.target.getVolume()), seconds: String(Math.floor(event.target.getCurrentTime())), rate: String(event.target.getPlaybackRate()) });
        }
        if (event.data === 2) {
          if (hostPausePending) hostPausePending = false;
          else if (visible) wantsPlayback = false;
        }
      },
      onPlaybackRateChange(event: StateEvent): void { notify({ action: "playback-rate", rate: String(event.data) }); },
      onError(event: StateEvent): void {
        const messages: Record<number, string> = { 5: "This browser couldn’t play the video.", 100: "This Subway Surfers video is no longer available.", 101: "YouTube has disabled embedded playback for this video.", 150: "YouTube has disabled embedded playback for this video.", 153: "YouTube couldn’t verify this player’s app identity." };
        failed(messages[event.data] ?? `YouTube couldn’t play the video (error ${event.data}).`, String(event.data));
      }
    }
  });
};

window.addEventListener("error", (event: ErrorEvent): void => failed(event.message, "-1"));
const script: HTMLScriptElement = document.createElement("script");
script.src = "https://www.youtube.com/iframe_api";
script.addEventListener("error", (): void => failed("YouTube couldn’t connect. Check your connection and retry.", "-2"));
initialization = setTimeout((): void => failed("YouTube took too long to connect. Check your connection and retry.", "-3"), 20000);
document.head.append(script);
