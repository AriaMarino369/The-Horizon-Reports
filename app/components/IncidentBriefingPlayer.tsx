"use client";

import { useEffect, useRef, useState } from "react";
import {
  CATEGORY_LABELS,
  CATEGORY_COLORS,
  flagEmoji,
  type TrendingIncidentMapData,
} from "@/app/components/trendingIncidentShared";
import { IncidentBriefingMapLoader } from "@/app/components/IncidentBriefingMapLoader";

// Reuses the same free Web Speech API narration approach as VoiceoverButton
// (zero cost, no API key, client-side only) — see that component for the
// tradeoffs. This player adds a cinematic "briefing video" shell around it:
// the same free OSM map tiles as the Global Conflict Map, flying to each
// incident's coordinates, plus a HUD timer and lower-third captions — built
// entirely from data already on that map (no new fields, no video file, no
// avatar API).
const RATE_KEY = "fgintel:voiceover-rate";
const VOICE_KEY = "fgintel:voiceover-voice";

function formatClock(totalSeconds: number): string {
  const m = Math.floor(totalSeconds / 60)
    .toString()
    .padStart(2, "0");
  const s = Math.floor(totalSeconds % 60)
    .toString()
    .padStart(2, "0");
  return `${m}:${s}`;
}

type Status = "idle" | "playing" | "paused" | "done";

export function IncidentBriefingPlayer({ incidents }: { incidents: TrendingIncidentMapData[] }) {
  const [open, setOpen] = useState(false);
  const [index, setIndex] = useState(0);
  const [status, setStatus] = useState<Status>("idle");
  const [elapsed, setElapsed] = useState(0);
  const genRef = useRef(0);
  const indexRef = useRef(0);

  useEffect(() => {
    if (!open) return;
    document.body.style.overflow = "hidden";
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") close();
    }
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = "";
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  useEffect(() => {
    if (status !== "playing") return;
    const id = window.setInterval(() => setElapsed((e) => e + 1), 1000);
    return () => window.clearInterval(id);
  }, [status]);

  useEffect(() => {
    if (!open || typeof window === "undefined" || !("speechSynthesis" in window)) return;
    return () => {
      genRef.current++;
      window.speechSynthesis.cancel();
    };
  }, [open]);

  function pickVoice(): SpeechSynthesisVoice | undefined {
    try {
      const saved = window.localStorage.getItem(VOICE_KEY);
      if (saved) {
        const match = window.speechSynthesis.getVoices().find((v) => v.voiceURI === saved);
        if (match) return match;
      }
    } catch {
      // ignore — fall back to default voice
    }
    return undefined;
  }

  function pickRate(): number {
    try {
      const saved = window.localStorage.getItem(RATE_KEY);
      if (saved) return parseFloat(saved);
    } catch {
      // ignore
    }
    return 1;
  }

  function speak(i: number) {
    const myGen = ++genRef.current;
    window.speechSynthesis.cancel();
    if (i >= incidents.length) {
      setStatus("done");
      return;
    }
    const inc = incidents[i];
    const text = `${CATEGORY_LABELS[inc.category]} reported in ${inc.country}. ${inc.title}. ${inc.summary}`;
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.rate = pickRate();
    const voice = pickVoice();
    if (voice) {
      utterance.lang = voice.lang;
      try {
        utterance.voice = voice;
      } catch {
        // fall back to default voice
      }
    }
    utterance.onend = () => {
      if (genRef.current !== myGen) return;
      const next = i + 1;
      indexRef.current = next;
      setIndex(next);
      speak(next);
    };
    utterance.onerror = () => {
      if (genRef.current !== myGen) return;
      setStatus("done");
    };
    window.speechSynthesis.speak(utterance);
    setStatus("playing");
  }

  function start() {
    setOpen(true);
    setIndex(0);
    indexRef.current = 0;
    setElapsed(0);
    setStatus("idle");
    window.setTimeout(() => speak(0), 150);
  }

  function togglePlayPause() {
    if (status === "playing") {
      window.speechSynthesis.pause();
      setStatus("paused");
    } else if (status === "paused") {
      window.speechSynthesis.resume();
      setStatus("playing");
    } else if (status === "done") {
      indexRef.current = 0;
      setIndex(0);
      setElapsed(0);
      speak(0);
    } else {
      speak(indexRef.current);
    }
  }

  function jump(i: number) {
    const clamped = Math.min(Math.max(i, 0), incidents.length - 1);
    indexRef.current = clamped;
    setIndex(clamped);
    speak(clamped);
  }

  function close() {
    genRef.current++;
    if (typeof window !== "undefined" && "speechSynthesis" in window) window.speechSynthesis.cancel();
    setOpen(false);
    setStatus("idle");
  }

  if (incidents.length === 0) return null;

  const current = incidents[Math.min(index, incidents.length - 1)];
  const color = CATEGORY_COLORS[current.category];

  return (
    <>
      <button
        type="button"
        onClick={start}
        className="stencil rounded border border-accent px-4 py-2 text-xs tracking-widest text-accent-strong transition-colors hover:bg-accent hover:text-background"
      >
        ▶ Play Incident Briefing
      </button>

      {open && (
        <div
          // z-[1100]: Leaflet's own panes/controls on this same page go up to
          // z-index 1000 (.leaflet-top/.leaflet-bottom), and .leaflet-container
          // doesn't establish its own stacking context (position: relative with
          // z-index: auto), so those values compete directly with this overlay's
          // at the same ancestor stacking level — a plain z-50 here was actually
          // losing to the live map and rendering underneath it.
          className="fixed inset-0 z-[1100] flex items-center justify-center bg-black/90 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Incident briefing"
        >
          <div className="relative flex w-full max-w-3xl flex-col overflow-hidden rounded border border-border bg-background shadow-2xl">
            <button
              type="button"
              onClick={close}
              aria-label="Close briefing"
              className="absolute right-3 top-3 z-20 rounded border border-border bg-background/70 px-2 py-1 font-mono text-xs text-muted hover:border-danger hover:text-danger"
            >
              ✕
            </button>

            <div className="relative aspect-video w-full overflow-hidden bg-[#0a0c08]">
              {/* Real map backdrop (same free OSM tiles as the Global
                  Conflict Map), flying to each incident's actual
                  coordinates — dragging/zoom controls are disabled so it
                  reads as a cinematic shot, not an interactive map.
                  `isolate` is load-bearing here: Leaflet's own panes/
                  controls go up to z-index 1000, and .leaflet-container
                  doesn't establish its own stacking context, so without
                  `isolate` those values escape this wrapper and paint
                  above the HUD/caption divs below (which have no z-index
                  of their own) regardless of DOM order — exactly what was
                  hiding them in practice. */}
              <div className="isolate pointer-events-none absolute inset-0">
                <IncidentBriefingMapLoader incidents={incidents} currentIndex={index} active={status !== "idle"} />
              </div>

              <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/85 via-transparent to-black/40" />

              {/* HUD */}
              <div className="absolute left-3 top-3 flex items-center gap-2 font-mono text-[10px] text-foreground">
                <span className={`h-1.5 w-1.5 rounded-full bg-danger ${status === "playing" ? "animate-pulse" : ""}`} />
                <span className="stencil tracking-widest">Global Conflict Monitor</span>
              </div>
              <div className="absolute right-3 top-3 flex flex-col items-end gap-0.5 font-mono text-[10px] text-muted">
                <span>{formatClock(elapsed)}</span>
                <span>
                  INCIDENT {Math.min(index, incidents.length - 1) + 1} / {incidents.length}
                </span>
              </div>

              {/* Lower-third caption */}
              <div className="absolute inset-x-0 bottom-0 flex flex-col gap-1.5 p-4">
                <div className="flex items-center gap-2">
                  <span className="text-lg leading-none">{flagEmoji(current.countryCode)}</span>
                  <span
                    className="stencil rounded px-1.5 py-0.5 text-[9px] font-semibold tracking-widest text-background"
                    style={{ backgroundColor: color }}
                  >
                    {CATEGORY_LABELS[current.category]}
                  </span>
                  <span className="font-mono text-[10px] uppercase tracking-widest text-gold">
                    {current.country}
                  </span>
                </div>
                <p className="text-sm font-semibold leading-snug text-foreground sm:text-base">{current.title}</p>
                <p className="line-clamp-2 text-xs text-muted">{current.summary}</p>
              </div>
            </div>

            {/* Transport controls */}
            <div className="flex items-center gap-2 border-t border-border bg-panel px-3 py-2">
              <button
                type="button"
                onClick={() => jump(index - 1)}
                disabled={index === 0}
                aria-label="Previous incident"
                className="rounded border border-border px-2 py-1 text-xs text-muted hover:border-accent hover:text-accent-strong disabled:opacity-30"
              >
                ⏮
              </button>
              <button
                type="button"
                onClick={togglePlayPause}
                aria-label={status === "playing" ? "Pause" : "Play"}
                className="stencil rounded border border-accent px-3 py-1 text-xs tracking-widest text-accent-strong hover:bg-accent hover:text-background"
              >
                {status === "playing" ? "⏸ Pause" : status === "done" ? "↻ Replay" : "▶ Play"}
              </button>
              <button
                type="button"
                onClick={() => jump(index + 1)}
                disabled={index >= incidents.length - 1}
                aria-label="Next incident"
                className="rounded border border-border px-2 py-1 text-xs text-muted hover:border-accent hover:text-accent-strong disabled:opacity-30"
              >
                ⏭
              </button>

              <div className="ml-2 flex flex-1 items-center gap-1">
                {incidents.map((inc, i) => (
                  <button
                    key={inc.id}
                    type="button"
                    onClick={() => jump(i)}
                    aria-label={`Jump to incident ${i + 1}`}
                    className="h-1.5 flex-1 rounded-full transition-colors"
                    style={{ backgroundColor: i <= index ? CATEGORY_COLORS[inc.category] : "var(--border)" }}
                  />
                ))}
              </div>

              <span className="hidden font-mono text-[10px] text-muted sm:inline">
                {status === "done" ? "Briefing complete" : "Experimental — test build"}
              </span>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
