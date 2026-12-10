import type { CSSProperties, KeyboardEvent, ReactElement } from "react";
import { useEffect, useMemo, useRef, useState } from "react";
import type { MouseEvent } from "react";
import {
  Captions,
  ExternalLink,
  Maximize2,
  Minimize2,
  Pause,
  PictureInPicture2,
  Play,
  RotateCcw,
  SkipBack,
  SkipForward,
  Square,
  SunMedium,
  Volume2
} from "lucide-react";
import type { Channel } from "../types/channel";
import { attachStream, HlsAttachment, PlayerTrack } from "../lib/hlsPlayer";
import { getPlatform } from "../../platform";
import type { XtreamEpgListing } from "../../shared/xtream";
import { decodeEpgText } from "../../shared/epg";

const loadingMessages = ["Laden...", "Heb je al gedraaid?", "Je moet OF draaien OF dagga bro..."];

type Props = {
  channel: Channel | null;
  programmeInfo: XtreamEpgListing[];
  mpvAvailable: boolean;
  onPlayWithMpv: (startSeconds?: number) => void;
  onStatus: (value: string) => void;
};

export default function PlayerPanel({ channel, programmeInfo, mpvAvailable, onPlayWithMpv, onStatus }: Props): ReactElement {
  const electronApi = getPlatform();
  const panelRef = useRef<HTMLElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const attachmentRef = useRef<HlsAttachment | null>(null);
  const [playerState, setPlayerState] = useState("Geen kanaal geselecteerd");
  const [hasError, setHasError] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const [audioTracks, setAudioTracks] = useState<PlayerTrack[]>([]);
  const [streamSubtitleTracks, setSubtitleTracks] = useState<PlayerTrack[]>([]);
  const subtitleChoiceRef = useRef(false);
  const [selectedAudio, setSelectedAudio] = useState<number>(-1);
  const [selectedSubtitle, setSelectedSubtitle] = useState<number>(-1);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [fullscreenControlsVisible, setFullscreenControlsVisible] = useState(true);
  const [brightness, setBrightness] = useState(100);
  const [loadingTextIndex, setLoadingTextIndex] = useState(0);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [isPaused, setIsPaused] = useState(true);
  const [urlIndex, setUrlIndex] = useState(0);
  const [resolvedSubtitles, setResolvedSubtitles] = useState<Array<{ url: string; label: string; language: string }>>([]);
  const subtitleTracks = useMemo(() => [
    ...streamSubtitleTracks,
    ...resolvedSubtitles.map((track, index) => ({ id: -2 - index, label: track.label, language: track.language }))
  ], [streamSubtitleTracks, resolvedSubtitles]);
  const resumeTimeRef = useRef(0);
  const retryCountRef = useRef(0);
  const controlsTimerRef = useRef<number | null>(null);
  const clickTimerRef = useRef<number | null>(null);
  const canPlay = Boolean(channel?.url);
  const playbackUrls = channel?.url ? [channel.url, channel.meta?.fallbackUrl].filter((url): url is string => Boolean(url)) : [];
  const currentPlaybackUrl = playbackUrls[Math.min(urlIndex, Math.max(0, playbackUrls.length - 1))] ?? "";
  const isLoadingVideo = Boolean(channel) && (playerState.includes("Laden") || playerState.includes("Buffering"));
  const showAudioControls = canPlay && (channel?.kind === "episode" || channel?.kind === "series" || channel?.kind === "movie");
  const showSubtitleControls = canPlay;
  const useNativePlayer = electronApi.supportsNativePlayer;
  const canSeek = canPlay && channel?.kind !== "live" && duration > 0 && !useNativePlayer;

  useEffect(() => {
    const onFullscreenChange = (): void => {
      const active = document.fullscreenElement === panelRef.current || document.fullscreenElement === videoRef.current;
      setIsFullscreen(active);
      setFullscreenControlsVisible(true);
      if (active) {
        scheduleControlsHide();
      } else if (controlsTimerRef.current) {
        window.clearTimeout(controlsTimerRef.current);
        controlsTimerRef.current = null;
      }
    };
    document.addEventListener("fullscreenchange", onFullscreenChange);
    return () => document.removeEventListener("fullscreenchange", onFullscreenChange);
  }, []);

  useEffect(() => {
    return () => {
      if (controlsTimerRef.current) {
        window.clearTimeout(controlsTimerRef.current);
        controlsTimerRef.current = null;
      }
      if (clickTimerRef.current) {
        window.clearTimeout(clickTimerRef.current);
        clickTimerRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (!isLoadingVideo) {
      setLoadingTextIndex(0);
      return;
    }

    const timer = window.setInterval(() => {
      setLoadingTextIndex((value) => (value + 1) % loadingMessages.length);
    }, 1550);
    return () => window.clearInterval(timer);
  }, [isLoadingVideo]);

  useEffect(() => {
    setUrlIndex(0);
    setSelectedSubtitle(-1);
    subtitleChoiceRef.current = false;
    resumeTimeRef.current = 0;
  }, [channel?.id]);

  useEffect(() => {
    const sourceTracks = channel?.meta?.subtitles ?? [];
    const objectUrls: string[] = [];
    let cancelled = false;

    setResolvedSubtitles([]);
    if (sourceTracks.length === 0) {
      return () => undefined;
    }

    void Promise.allSettled(
      sourceTracks.map(async (track, index) => {
        const loaded = await electronApi.loadSubtitle(track.url);
        const blobUrl = URL.createObjectURL(new Blob([loaded.content], { type: "text/vtt" }));
        objectUrls.push(blobUrl);
        return {
          url: blobUrl,
          label: track.label ?? `Ondertiteling ${index + 1}`,
          language: track.language ?? "und"
        };
      })
    )
      .then((results) => {
        if (!cancelled) {
          setResolvedSubtitles(results.flatMap((result) => result.status === "fulfilled" ? [result.value] : []));
        }
        else objectUrls.forEach((url) => URL.revokeObjectURL(url));
      })
      .catch(() => {
        if (!cancelled) {
          setResolvedSubtitles([]);
        }
      });

    return () => {
      cancelled = true;
      objectUrls.forEach((url) => URL.revokeObjectURL(url));
    };
  }, [channel?.id, electronApi]);

  useEffect(() => {
    if (subtitleChoiceRef.current || !channel || channel.kind === "live") return;
    const dutch = subtitleTracks.find((track) => /^(nl|nld|dut)(?:$|[-_])/i.test(track.language ?? "") || /\b(nederlands|dutch|nld|dut|nl)\b/i.test(track.label));
    if (dutch) selectSubtitle(dutch.id);
  }, [subtitleTracks, channel?.id]);

  useEffect(() => {
    const video = videoRef.current;
    if (!channel || !currentPlaybackUrl) {
      setPlayerState(channel?.kind === "series" ? "Open een serie om afleveringen te laden." : "Geen kanaal geselecteerd");
      return;
    }

    setHasError(false);
    retryCountRef.current = 0;
    setAudioTracks([]);
    setSubtitleTracks([]);
    setSelectedAudio(-1);
    setCurrentTime(0);
    setDuration(0);
    setIsPaused(true);
    setPlayerState("Laden...");
    if (useNativePlayer) {
      void electronApi
        .playNative?.({
          url: currentPlaybackUrl,
          title: channel.name,
          subtitle: channel.group,
          logo: channel.logo,
          isLive: channel.kind === "live",
          startPositionMs: resumeTimeRef.current > 2 ? Math.floor(resumeTimeRef.current * 1000) : undefined,
          fallbackUrls: channel.meta?.fallbackUrl ? [channel.meta.fallbackUrl] : undefined
        })
        .then((result) => {
          if (!result || result.ok) {
            setIsPaused(false);
            setPlayerState(`Speelt native: ${channel.name}`);
            return;
          }
          setHasError(true);
          setPlayerState(result.error);
          onStatus(result.error);
        })
        .catch((error: unknown) => {
          const message = error instanceof Error ? error.message : "Native Android-player kon niet starten.";
          setHasError(true);
          setPlayerState(message);
          onStatus(message);
        });
      return;
    }

    if (!video) {
      return;
    }

    attachmentRef.current?.destroy();
    attachmentRef.current = attachStream(video, currentPlaybackUrl, {
      onError: (message) => {
        if (urlIndex < playbackUrls.length - 1) {
          setPlayerState("HLS variant niet beschikbaar, originele stream proberen...");
          setUrlIndex((value) => value + 1);
          return;
        }
        setHasError(true);
        setPlayerState(message);
        onStatus(message);
      },
      onTracks: (tracks) => {
        setAudioTracks(tracks.audioTracks);
        setSubtitleTracks(tracks.subtitleTracks);
        setSelectedAudio((current) => (current === -1 && tracks.audioTracks.length > 0 ? 0 : current));
      }
    });

    const onWaiting = (): void => setPlayerState("Buffering...");
    const onPlaying = (): void => {
      setIsPaused(false);
      setPlayerState(`Speelt: ${channel.name}`);
    };
    const onPause = (): void => setIsPaused(true);
    const onLoadedMetadata = (): void => {
      setDuration(Number.isFinite(video.duration) ? video.duration : 0);
    };
    const onTimeUpdate = (): void => {
      if (Number.isFinite(video.currentTime)) {
        resumeTimeRef.current = video.currentTime;
        setCurrentTime(video.currentTime);
      }
      if (Number.isFinite(video.duration)) {
        setDuration(video.duration);
      }
    };
    const onStalled = (): void => { if (!video.seeking) retryPlayback("Stream hapert, opnieuw verbinden..."); };
    const onError = (): void => {
      setHasError(true);
      const message = video.currentSrc.includes(".ts")
        ? "Deze TS-stream heeft MPV nodig of een HLS (.m3u8) variant."
        : "Stream niet bereikbaar of niet ondersteund.";
      setPlayerState(message);
      onStatus(message);
      retryPlayback(message);
    };

    video.addEventListener("waiting", onWaiting);
    video.addEventListener("playing", onPlaying);
    video.addEventListener("pause", onPause);
    video.addEventListener("loadedmetadata", onLoadedMetadata);
    video.addEventListener("durationchange", onLoadedMetadata);
    video.addEventListener("timeupdate", onTimeUpdate);
    video.addEventListener("stalled", onStalled);
    video.addEventListener("error", onError);
    void video.play().catch(() => {
      setPlayerState("Klik op play om te starten.");
    });

    return () => {
      video.removeEventListener("waiting", onWaiting);
      video.removeEventListener("playing", onPlaying);
      video.removeEventListener("pause", onPause);
      video.removeEventListener("loadedmetadata", onLoadedMetadata);
      video.removeEventListener("durationchange", onLoadedMetadata);
      video.removeEventListener("timeupdate", onTimeUpdate);
      video.removeEventListener("stalled", onStalled);
      video.removeEventListener("error", onError);
      attachmentRef.current?.destroy();
      attachmentRef.current = null;
    };
  }, [channel, currentPlaybackUrl, electronApi, onStatus, playbackUrls.length, reloadKey, urlIndex, useNativePlayer]);

  function play(): void {
    if (useNativePlayer) {
      void electronApi.resumeNative?.();
      setIsPaused(false);
      return;
    }
    void videoRef.current?.play();
  }

  function pause(): void {
    if (useNativePlayer) {
      void electronApi.pauseNative?.();
      setIsPaused(true);
      setPlayerState("Gepauzeerd");
      return;
    }
    videoRef.current?.pause();
    setPlayerState("Gepauzeerd");
  }

  function togglePlayPause(): void {
    if (useNativePlayer) {
      if (isPaused) play(); else pause();
      return;
    }
    const video = videoRef.current;
    if (!video || !canPlay) {
      return;
    }

    if (video.paused) {
      void video.play();
      return;
    }

    pause();
  }

  function seekTo(seconds: number): void {
    const video = videoRef.current;
    if (!video || !canSeek || !Number.isFinite(seconds)) return;
    const target = Math.max(0, Math.min(duration, seconds));
    try {
      video.currentTime = target;
      resumeTimeRef.current = target;
      setCurrentTime(target);
      showFullscreenControls();
    } catch { onStatus("Spoelen is nog niet beschikbaar voor deze stream."); }
  }

  function handlePlayerKeyDown(event: KeyboardEvent<HTMLElement>): void {
    showFullscreenControls();
    if ((event.target as HTMLElement).closest("input, select, button, textarea") || event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
      if (!canSeek) return;
      event.preventDefault();
      seekTo((videoRef.current?.currentTime ?? currentTime) + (event.key === "ArrowRight" ? 10 : -10));
    } else if (event.key === " ") {
      event.preventDefault();
      togglePlayPause();
    }
  }

  function stop(): void {
    if (useNativePlayer) {
      void electronApi.stopNative?.();
      setIsPaused(true);
      setPlayerState("Gestopt");
      return;
    }
    const video = videoRef.current;
    if (!video) {
      return;
    }
    video.pause();
    video.currentTime = 0;
    setPlayerState("Gestopt");
  }

  function selectAudio(trackId: number): void {
    setSelectedAudio(trackId);
    attachmentRef.current?.setAudioTrack(trackId);
  }

  function selectSubtitle(trackId: number): void {
    subtitleChoiceRef.current = true;
    setSelectedSubtitle(trackId);
    videoRef.current?.querySelectorAll("track").forEach((element) => { element.track.mode = "disabled"; });
    if (trackId < 0) {
      const video = videoRef.current;
      if (video) {
        Array.from(video.textTracks).forEach((track) => {
          track.mode = "disabled";
        });
      }
      attachmentRef.current?.setSubtitleTrack(-1);
      if (trackId <= -2 && videoRef.current) {
        const external = videoRef.current.querySelectorAll("track")[-trackId - 2];
        if (external) external.track.mode = "showing";
      }
      return;
    }
    attachmentRef.current?.setSubtitleTrack(trackId);
  }

  return (
    <section
      ref={panelRef}
      className={isFullscreen ? `player-panel fullscreen ${fullscreenControlsVisible ? "controls-visible" : "controls-hidden"}` : "player-panel"}
      onMouseMove={showFullscreenControls}
      onMouseDown={showFullscreenControls}
      onKeyDown={handlePlayerKeyDown}
    >
      <div className="video-frame" tabIndex={canPlay ? 0 : -1} aria-label="Video · spatie voor pauze, pijltjes voor spoelen" onClick={handleVideoClick} onDoubleClick={handleVideoDoubleClick}>
        {canPlay && useNativePlayer ? (
          <div className="video-placeholder native-player-placeholder">
            Native Android TV-player actief
          </div>
        ) : canPlay ? (
          <video ref={videoRef} playsInline style={{ filter: `brightness(${brightness}%)` }}>
            {resolvedSubtitles.map((track, index) => (
              <track
                key={`${track.url}-${index}`}
                src={track.url}
                kind="subtitles"
                srcLang={track.language ?? "und"}
                label={track.label ?? `Ondertiteling ${index + 1}`}
              />
            ))}
          </video>
        ) : (
          <div className="video-placeholder">
            {channel?.kind === "series" ? "Selecteer een serie om afleveringen te openen" : "Laad een playlist en kies een kanaal"}
          </div>
        )}
        {isLoadingVideo && (
          <div className="video-loading">
            <div className="loading-spinner" />
            <strong>{loadingMessages[loadingTextIndex]}</strong>
          </div>
        )}
      </div>
      <div className="player-details">
        <div className="now-playing">
          <div>
            <span>Nu geselecteerd</span>
            <h2>{channel?.name ?? "Geen kanaal"}</h2>
            <p>{channel?.group ?? "Open een M3U of M3U8 playlist om te starten."}</p>
          </div>
          <div className={hasError ? "player-state error" : "player-state"}>{playerState}</div>
        </div>
        {canPlay && <div className="player-timeline">
          <span>{formatClock(currentTime)}</span>
          <input
            type="range"
            aria-label="Afspeelpositie"
            aria-valuetext={`${formatClock(currentTime)} van ${formatClock(duration)}`}
            min={0}
            max={duration || 1}
            step={1}
            value={Math.min(currentTime, duration || 1)}
            disabled={!canSeek}
            onChange={(event) => seekTo(Number(event.target.value))}
            style={{ "--seek-progress": `${duration > 0 ? Math.min(100, currentTime / duration * 100) : 0}%` } as CSSProperties}
          />
          <span>{duration > 0 ? formatClock(duration) : channel?.kind === "live" ? "LIVE" : "--:--"}</span>
        </div>}
        <div className="player-controls">
          <button className="icon-control" onClick={togglePlayPause} disabled={!canPlay} title={isPaused ? "Afspelen" : "Pauzeren"} aria-label={isPaused ? "Afspelen" : "Pauzeren"}>
            {isPaused ? <Play size={18} /> : <Pause size={18} />}
          </button>
          <button className="icon-control seek-control" onClick={() => seekTo((videoRef.current?.currentTime ?? currentTime) - 10)} disabled={!canSeek} title="10 seconden terug" aria-label="10 seconden terug">
            <SkipBack size={18} /><small>10</small>
          </button>
          <button className="icon-control seek-control" onClick={() => seekTo((videoRef.current?.currentTime ?? currentTime) + 10)} disabled={!canSeek} title="10 seconden vooruit" aria-label="10 seconden vooruit">
            <SkipForward size={18} /><small>10</small>
          </button>
          <button className="icon-control" onClick={stop} disabled={!canPlay} title="Stop" aria-label="Stop">
            <Square size={18} />
          </button>
          <button
            className="icon-control"
            onClick={() => setReloadKey((value) => value + 1)}
            disabled={!canPlay}
            title="Herlaad stream"
            aria-label="Herlaad stream"
          >
            <RotateCcw size={18} />
          </button>
          <button
            className="icon-control"
            onClick={() => onPlayWithMpv(resumeTimeRef.current)}
            disabled={!canPlay || !mpvAvailable || useNativePlayer}
            title="Open met MPV vanaf huidige positie"
            aria-label="Open met MPV vanaf huidige positie"
          >
            <ExternalLink size={18} />
          </button>
          <button className="icon-control" onClick={togglePictureInPicture} disabled={!canPlay} title="Picture-in-picture" aria-label="Picture-in-picture">
            <PictureInPicture2 size={18} />
          </button>
          <button className="icon-control" onClick={toggleFullscreen} disabled={!channel} title="Fullscreen" aria-label="Fullscreen">
            {isFullscreen ? <Minimize2 size={18} /> : <Maximize2 size={18} />}
          </button>
        </div>
        {(showAudioControls || showSubtitleControls) && (
          <div className="track-controls">
            <label className="brightness-control">
              <SunMedium size={16} />
              <input
                type="range"
                min="35"
                max="125"
                step="5"
                value={brightness}
                onChange={(event) => setBrightness(Number(event.target.value))}
                aria-label="Helderheid"
              />
              <span>{brightness}%</span>
            </label>
            {showAudioControls && (
              <label>
                <Volume2 size={16} />
                <select aria-label="Audiotaal" value={selectedAudio} disabled={audioTracks.length === 0} onChange={(event) => selectAudio(Number(event.target.value))}>
                  {audioTracks.length === 0 ? (
                    <option value={-1}>Standaard audio</option>
                  ) : (
                    audioTracks.map((track) => (
                      <option key={track.id} value={track.id}>
                        {track.label}
                      </option>
                    ))
                  )}
                </select>
              </label>
            )}
            {showSubtitleControls && (
              <label>
                <Captions size={16} />
                <select aria-label="Ondertiteling" value={selectedSubtitle} disabled={subtitleTracks.length === 0} onChange={(event) => selectSubtitle(Number(event.target.value))}>
                  <option value={-1}>Ondertiteling uit</option>
                  {subtitleTracks.map((track) => (
                    <option key={track.id} value={track.id}>
                      {track.label}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>
        )}
        {programmeInfo.length > 0 && (
          <div className="programme-info">
            {programmeInfo.map((item, index) => (
              <div className={index === 0 ? "programme-card active" : "programme-card"} key={`${item.id ?? index}-${item.start ?? ""}`}>
                <strong>{decodeText(item.title ?? "Programma")}</strong>
                <span>{formatProgrammeTime(item)}</span>
                {item.description && <p>{decodeText(item.description)}</p>}
              </div>
            ))}
          </div>
        )}
        {channel?.meta?.plot && (
          <div className="media-info-card">
            <strong>{channel.kind === "episode" ? "Aflevering info" : "Info"}</strong>
            {(channel.meta.season || channel.meta.episode) && (
              <span>
                {channel.meta.season ? `Seizoen ${channel.meta.season}` : ""}
                {channel.meta.season && channel.meta.episode ? " · " : ""}
                {channel.meta.episode ? `Aflevering ${channel.meta.episode}` : ""}
              </span>
            )}
            <p>{channel.meta.plot}</p>
          </div>
        )}
        {!useNativePlayer && !mpvAvailable && <div className="mpv-note">MPV fallback niet beschikbaar</div>}
      </div>
    </section>
  );

  async function toggleFullscreen(): Promise<void> {
    const panel = panelRef.current;
    const video = videoRef.current;
    if (!panel) {
      return;
    }

    if (document.fullscreenElement) {
      await document.exitFullscreen();
      return;
    }

    try {
      setFullscreenControlsVisible(true);
      await panel.requestFullscreen();
    } catch {
      setFullscreenControlsVisible(true);
      await requestVideoFullscreen(video);
    }
  }

  function handleVideoClick(event: MouseEvent<HTMLDivElement>): void {
    if ((event.target as HTMLElement).closest("button")) {
      return;
    }
    if (clickTimerRef.current) {
      window.clearTimeout(clickTimerRef.current);
    }
    clickTimerRef.current = window.setTimeout(() => {
      togglePlayPause();
      clickTimerRef.current = null;
    }, 190);
  }

  function handleVideoDoubleClick(event: MouseEvent<HTMLDivElement>): void {
    if ((event.target as HTMLElement).closest("button")) {
      return;
    }
    if (clickTimerRef.current) {
      window.clearTimeout(clickTimerRef.current);
      clickTimerRef.current = null;
    }
    void toggleFullscreen();
  }

  async function togglePictureInPicture(): Promise<void> {
    const video = videoRef.current;
    if (!video || !document.pictureInPictureEnabled) {
      onStatus("Picture-in-picture niet beschikbaar voor deze stream.");
      return;
    }

    try {
      if (document.pictureInPictureElement === video) {
        await document.exitPictureInPicture();
        return;
      }
      await video.requestPictureInPicture();
      onStatus("Picture-in-picture geopend");
    } catch {
      onStatus("Picture-in-picture kon niet worden geopend.");
    }
  }

  function showFullscreenControls(): void {
    if (!isFullscreen) {
      return;
    }
    setFullscreenControlsVisible(true);
    scheduleControlsHide();
  }

  function scheduleControlsHide(): void {
    if (controlsTimerRef.current) {
      window.clearTimeout(controlsTimerRef.current);
    }
    controlsTimerRef.current = window.setTimeout(() => {
      setFullscreenControlsVisible(false);
      controlsTimerRef.current = null;
    }, 2600);
  }

  function retryPlayback(message: string): void {
    const video = videoRef.current;
    if (!video || retryCountRef.current >= 2 || channel?.kind === "live") {
      return;
    }

    const resumeAt = resumeTimeRef.current;
    retryCountRef.current += 1;
    setPlayerState(message);
    window.setTimeout(() => {
      setReloadKey((value) => value + 1);
      window.setTimeout(() => {
        const nextVideo = videoRef.current;
        if (nextVideo && resumeAt > 2) {
          try {
            nextVideo.currentTime = Math.max(0, resumeAt - 1);
          } catch {
            // Some HLS/VOD manifests do not allow immediate seeking until metadata is ready.
          }
        }
      }, 900);
    }, 700);
  }
}

function decodeText(value: string): string {
  return decodeEpgText(value);
}

function formatProgrammeTime(item: XtreamEpgListing): string {
  const start = formatTimestamp(item.start_timestamp) || item.start || "";
  const end = formatTimestamp(item.stop_timestamp) || item.end || "";
  return [start, end].filter(Boolean).join(" - ");
}

function formatTimestamp(value?: string): string {
  if (!value) {
    return "";
  }
  const timestamp = Number(value);
  if (!Number.isFinite(timestamp)) {
    return "";
  }
  return new Date(timestamp * 1000).toLocaleTimeString("nl-NL", { hour: "2-digit", minute: "2-digit" });
}

function formatClock(value: number): string {
  if (!Number.isFinite(value) || value <= 0) {
    return "00:00";
  }
  const totalSeconds = Math.floor(value);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  if (hours > 0) {
    return `${hours}:${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
  }
  return `${minutes}:${String(seconds).padStart(2, "0")}`;
}

async function requestVideoFullscreen(video: HTMLVideoElement | null): Promise<void> {
  if (!video) {
    return;
  }

  const fullscreenVideo = video as HTMLVideoElement & {
    webkitRequestFullscreen?: () => Promise<void> | void;
    msRequestFullscreen?: () => Promise<void> | void;
  };

  if (fullscreenVideo.requestFullscreen) {
    await fullscreenVideo.requestFullscreen();
    return;
  }

  if (fullscreenVideo.webkitRequestFullscreen) {
    await fullscreenVideo.webkitRequestFullscreen();
    return;
  }

  if (fullscreenVideo.msRequestFullscreen) {
    await fullscreenVideo.msRequestFullscreen();
  }
}
