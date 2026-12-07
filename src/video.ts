type VideoMessage = { action: "ready" | "playing" | "buffering" | "paused" | "playback-rate" | "error"; muted?: string; volume?: string; seconds?: string; rate?: string; code?: string; detail?: string };
type YouTubePlayer = { playVideo: () => void; pauseVideo: () => void; unMute: () => void; isMuted: () => boolean; getVolume: () => number; setVolume: (volume: number) => void; getPlayerState: () => number; getCurrentTime: () => number; getPlaybackRate: () => number; setPlaybackRate: (rate: number) => void };
type PlayerEvent = { target: YouTubePlayer };
type StateEvent = PlayerEvent & { data: number };
type PlayerOptions = { events: { onReady: (event: PlayerEvent) => void; onStateChange: (event: StateEvent) => void; onPlaybackRateChange: (event: StateEvent) => void; onAutoplayBlocked: () => void; onError: (event: StateEvent) => void } };
type VideoWindow = Window & { webkit: { messageHandlers: { video: { postMessage: (message: VideoMessage) => void } } }; YT?: { Player: new (id: string, options: PlayerOptions) => YouTubePlayer }; onYouTubeIframeAPIReady?: () => void; loopVideo?: { beginWork: () => void; resume: () => void; suspend: () => void } };
const videoWindow: VideoWindow = window as unknown as VideoWindow;
const videoId: string = "AwQSObT2VCo";
const playbackRate: number = 2;
let player: YouTubePlayer | null = null;
let visible: boolean = false;
let wantsPlayback: boolean = true;
let hostPausePending: boolean = false;
let deadline: ReturnType<typeof setTimeout> | null = null;
let hasFailed: boolean = false;

function notify(message: VideoMessage): void { videoWindow.webkit.messageHandlers.video.postMessage(message); }

function clearDeadline(): void {
  if (deadline !== null) clearTimeout(deadline);
  deadline = null;
}

function failed(detail: string, code: string): void {
  if (hasFailed) return;
  hasFailed = true;
  clearDeadline();
  player?.pauseVideo();
  notify({ action: "error", detail, code });
}

function awaitPlayback(): void {
  if (deadline !== null) return;
  deadline = setTimeout((): void => failed("The Brain rot video is taking too long to start. Check your connection and retry.", "-4"), 15000);
}

function play(): void {
  if (!player || hasFailed || !wantsPlayback) return;
  if (player.getPlayerState() !== 1) awaitPlayback();
  player.playVideo();
}

videoWindow.loopVideo = {
  beginWork(): void { visible = true; wantsPlayback = true; play(); },
  resume(): void { visible = true; play(); },
  suspend(): void {
    visible = false;
    if (player) clearDeadline();
    if (player && [1, 3].includes(player.getPlayerState())) { hostPausePending = true; player.pauseVideo(); }
  }
};

videoWindow.onYouTubeIframeAPIReady = (): void => {
  if (!videoWindow.YT) throw new Error("The YouTube player API did not load.");
  new videoWindow.YT.Player("player", {
    events: {
      onReady(event: PlayerEvent): void { if (hasFailed) return; clearDeadline(); player = event.target; player.setVolume(100); player.unMute(); player.setPlaybackRate(playbackRate); notify({ action: "ready" }); },
      onStateChange(event: StateEvent): void {
        if (hasFailed) return;
        if (event.data === 1) {
          if (!visible) { hostPausePending = true; event.target.pauseVideo(); return; }
          clearDeadline();
          wantsPlayback = true;
          notify({ action: "playing", muted: String(event.target.isMuted()), volume: String(event.target.getVolume()), seconds: String(Math.floor(event.target.getCurrentTime())), rate: String(event.target.getPlaybackRate()) });
        }
        if (event.data === 2) {
          clearDeadline();
          if (hostPausePending) hostPausePending = false;
          else if (visible) wantsPlayback = false;
          notify({ action: "paused" });
        }
        if (event.data === 3 && visible) { awaitPlayback(); notify({ action: "buffering" }); }
      },
      onPlaybackRateChange(event: StateEvent): void { notify({ action: "playback-rate", rate: String(event.data) }); },
      onAutoplayBlocked(): void { failed("YouTube blocked playback. Retry Brain rot video to start it again.", "-5"); },
      onError(event: StateEvent): void {
        const messages: Record<number, string> = { 5: "This browser couldn’t play the Brain rot video.", 100: "This Brain rot video is no longer available.", 101: "YouTube has disabled embedded playback for this Brain rot video.", 150: "YouTube has disabled embedded playback for this Brain rot video.", 153: "YouTube couldn’t verify this player’s app identity." };
        failed(messages[event.data] ?? `YouTube couldn’t play the Brain rot video (error ${event.data}).`, String(event.data));
      }
    }
  });
};

window.addEventListener("error", (event: ErrorEvent): void => failed(event.message, "-1"));
// Fetch the embed and API together instead of waiting for the API before creating the iframe.
const frame: HTMLIFrameElement = document.createElement("iframe");
frame.id = "player";
frame.title = "Brain rot video";
frame.width = "100%";
frame.height = "100%";
frame.allow = "autoplay; encrypted-media; picture-in-picture";
frame.referrerPolicy = "strict-origin-when-cross-origin";
frame.src = `https://www.youtube-nocookie.com/embed/${videoId}?${new URLSearchParams({ enablejsapi: "1", autoplay: "0", loop: "1", playlist: videoId, start: "30", playsinline: "1", rel: "0", fs: "0", disablekb: "1", origin: "https://com.suhail.interlude" })}`;
const mount: HTMLElement | null = document.getElementById("player");
if (!mount) throw new Error("The video player container is missing.");
mount.replaceWith(frame);
const script: HTMLScriptElement = document.createElement("script");
script.src = "https://www.youtube.com/iframe_api";
script.addEventListener("error", (): void => failed("YouTube couldn’t connect. Check your connection and retry.", "-2"));
deadline = setTimeout((): void => failed("YouTube took too long to connect. Check your connection and retry.", "-3"), 20000);
document.head.append(script);
