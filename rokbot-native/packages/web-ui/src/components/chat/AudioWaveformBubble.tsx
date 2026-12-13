import React, { useCallback, useRef, useState } from 'react';
import { Download, Pause, Play } from 'lucide-react';

export const WAVEFORM_BARS = [
  0.34, 0.58, 0.42, 0.86, 0.65, 0.48, 0.92, 0.74, 0.52, 0.38, 0.79, 0.95,
  0.62, 0.44, 0.84, 0.68, 0.51, 0.89, 0.71, 0.46, 0.63, 0.49, 0.76, 0.41,
];

export type WaveformSpeed = 1 | 1.5 | 2;

export function formatMediaClock(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const total = Math.floor(seconds);
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

export function formatWaveformSpeed(speed: WaveformSpeed): string {
  return `${speed}×`;
}

export function cycleWaveformSpeed(speed: WaveformSpeed): WaveformSpeed {
  return speed === 1 ? 1.5 : speed === 1.5 ? 2 : 1;
}

interface WaveformBarsProps {
  progress: number;
  bars?: number[];
  label: string;
  playing?: boolean;
  onSeekRatio?: (ratio: number) => void;
  heightClass?: string;
}

export const WaveformScrubBars: React.FC<WaveformBarsProps> = ({
  progress,
  bars = WAVEFORM_BARS,
  label,
  playing = false,
  onSeekRatio,
  heightClass = 'h-5',
}) => {
  const trackRef = useRef<HTMLDivElement>(null);
  const draggingRef = useRef(false);

  const ratioFromClientX = useCallback((clientX: number): number => {
    const el = trackRef.current;
    if (!el) return 0;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0) return 0;
    return Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
  }, []);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!onSeekRatio) return;
    draggingRef.current = true;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    onSeekRatio(ratioFromClientX(e.clientX));
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current || !onSeekRatio) return;
    onSeekRatio(ratioFromClientX(e.clientX));
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current) return;
    draggingRef.current = false;
    e.currentTarget.releasePointerCapture?.(e.pointerId);
  };

  const clamped = Math.min(1, Math.max(0, progress));

  return (
    <div
      ref={trackRef}
      role="slider"
      tabIndex={onSeekRatio ? 0 : undefined}
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(clamped * 100)}
      data-testid="waveform-scrub-track"
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      onKeyDown={(e) => {
        if (!onSeekRatio) return;
        if (e.key === 'ArrowRight') {
          e.preventDefault();
          onSeekRatio(Math.min(1, clamped + 0.1));
        } else if (e.key === 'ArrowLeft') {
          e.preventDefault();
          onSeekRatio(Math.max(0, clamped - 0.1));
        }
      }}
      className={`flex items-center gap-[2.5px] ${heightClass} select-none touch-none ${
        onSeekRatio ? 'cursor-pointer' : ''
      }`}
    >
      {bars.map((amp, i) => {
        const barRatio = (i + 0.5) / bars.length;
        const active = barRatio <= clamped;
        return (
          <button
            key={i}
            type="button"
            tabIndex={-1}
            data-testid={`waveform-bar-${i}`}
            data-active={active ? 'true' : 'false'}
            onClick={(e) => {
              e.stopPropagation();
              onSeekRatio?.(barRatio);
            }}
            style={{ height: `${Math.round(4 + amp * 16)}px` }}
            className={`w-[2.5px] rounded-full transition-colors duration-150 ${
              active
                ? 'bg-[var(--rok-blue-accent)]'
                : playing
                  ? 'bg-[var(--rok-text-muted)]/45'
                  : 'bg-[var(--rok-text-muted)]/35'
            } ${onSeekRatio ? 'cursor-pointer' : ''}`}
          />
        );
      })}
    </div>
  );
};

export interface AudioWaveformBubbleProps {
  src: string;
  name: string;
  isUser?: boolean;
  onDownload?: () => void;
}

export const AudioWaveformBubble: React.FC<AudioWaveformBubbleProps> = ({
  src,
  name,
  onDownload,
}) => {
  const audioRef = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);
  const [duration, setDuration] = useState(0);
  const [currentTime, setCurrentTime] = useState(0);
  const [speed, setSpeed] = useState<WaveformSpeed>(1);

  const togglePlay = () => {
    const el = audioRef.current;
    if (!el) return;
    if (el.paused) {
      el.playbackRate = speed;
      void el.play().catch(() => undefined);
    } else {
      el.pause();
    }
  };

  const handleCycleSpeed = () => {
    const next = cycleWaveformSpeed(speed);
    setSpeed(next);
    if (audioRef.current) audioRef.current.playbackRate = next;
  };

  const seekByRatio = (ratio: number) => {
    const el = audioRef.current;
    if (!el) return;
    const total = Number.isFinite(el.duration) && el.duration > 0 ? el.duration : duration;
    if (!total) return;
    const target = Math.min(total, Math.max(0, ratio * total));
    el.currentTime = target;
    setCurrentTime(target);
  };

  const progress = duration > 0 ? Math.min(1, currentTime / duration) : 0;

  return (
    <div
      data-testid="audio-waveform-bubble"
      className="flex items-center gap-2.5 px-2.5 py-2 rounded-[26px] w-fit min-w-[244px] max-w-[356px] border bg-[var(--rok-bg-card)] border-[var(--rok-border)] text-[var(--rok-text-primary)] shadow-xs"
    >
      <audio
        ref={audioRef}
        src={src}
        preload="metadata"
        onLoadedMetadata={(e) => {
          const d = e.currentTarget.duration;
          if (Number.isFinite(d) && d > 0) setDuration(d);
        }}
        onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => {
          setPlaying(false);
          setCurrentTime(0);
        }}
      />

      <button
        type="button"
        data-testid="audio-waveform-play-btn"
        onClick={togglePlay}
        aria-label={playing ? 'Pause' : 'Play'}
        className="w-8 h-8 rounded-full flex items-center justify-center shrink-0 cursor-pointer transition active:scale-95 bg-[var(--rok-accent)] text-[var(--rok-accent-text)] hover:opacity-90"
      >
        {playing ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5 ml-0.5" />}
      </button>

      <div className="flex-1 min-w-0">
        <WaveformScrubBars
          progress={progress}
          label={name}
          playing={playing}
          onSeekRatio={seekByRatio}
        />
        <div className="flex items-center justify-between text-[10.5px] text-[var(--rok-text-muted)] font-mono tabular-nums mt-0.5">
          <span data-testid="audio-waveform-timer" className="tabular-nums">
            {formatMediaClock(currentTime)}
            {duration > 0 ? ` / ${formatMediaClock(duration)}` : ''}
          </span>
          <span className="truncate max-w-[115px] ml-2 font-sans">{name}</span>
        </div>
      </div>

      <button
        type="button"
        data-testid="audio-waveform-speed-btn"
        onClick={handleCycleSpeed}
        className="h-6 px-2 rounded-full text-[10.5px] font-mono tabular-nums font-semibold shrink-0 cursor-pointer bg-[var(--rok-bg-surface-2)] text-[var(--rok-text-primary)] hover:opacity-80 transition"
      >
        {formatWaveformSpeed(speed)}
      </button>

      {onDownload && (
        <button
          type="button"
          onClick={onDownload}
          aria-label="Download audio"
          className="w-6 h-6 rounded-full flex items-center justify-center text-[var(--rok-text-secondary)] hover:text-[var(--rok-text-primary)] hover:bg-[var(--rok-bg-surface-2)] shrink-0 cursor-pointer transition"
        >
          <Download className="w-3.5 h-3.5" />
        </button>
      )}
    </div>
  );
};
