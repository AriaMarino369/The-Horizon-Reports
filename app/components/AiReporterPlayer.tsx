"use client";

import { useEffect, useRef, useState } from "react";
import type { VoiceoverSegment } from "@/app/components/VoiceoverButton";
import { REGION_LABELS } from "@/lib/sources";
import type { Region } from "@/generated/prisma/client";

// Same free Web Speech API narration as VoiceoverButton (zero cost, no API
// key) wrapped in a broadcast-style video shell: an abstract animated
// "anchor" avatar (no real face — a true photorealistic talking-head would
// need a paid third-party avatar API such as D-ID/HeyGen/Synthesia, each
// billed per generated minute) plus karaoke-style lower-third captions
// driven by SpeechSynthesisUtterance's word-boundary events. This is a
// deliberately low-cost prototype to validate the concept before committing
// to a paid avatar service.
const RATE_KEY = "fgintel:voiceover-rate";
const VOICE_KEY = "fgintel:voiceover-voice";
const BAR_COUNT = 5;

type Status = "idle" | "playing" | "paused" | "done";

type Word = { text: string; start: number };

function wordsOf(text: string): Word[] {
  return [...text.matchAll(/\S+/g)].map((m) => ({ text: m[0], start: m.index ?? 0 }));
}

export function AiReporterPlayer({
  segments,
  title,
  region,
  country,
}: {
  segments: VoiceoverSegment[];
  title: string;
  region: Region;
  country?: string | null;
}) {
  const [open, setOpen] = useState(false);
  const [index, setIndex] = useState(0);
  const [status, setStatus] = useState<Status>("idle");
  const [activeWord, setActiveWord] = useState(0);
  const genRef = useRef(0);
  const indexRef = useRef(0);
  const wordsRef = useRef<Word[]>([]);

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
    return () => {
      genRef.current++;
      if (typeof window !== "undefined" && "speechSynthesis" in window) window.speechSynthesis.cancel();
    };
  }, []);

  function pickVoice(): SpeechSynthesisVoice | undefined {
    try {
      const saved = window.localStorage.getItem(VOICE_KEY);
      if (saved) return window.speechSynthesis.getVoices().find((v) => v.voiceURI === saved);
    } catch {
      // ignore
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
    if (i >= segments.length) {
      setStatus("done");
      return;
    }
    const seg = segments[i];
    wordsRef.current = wordsOf(seg.text);
    setActiveWord(0);
    const utterance = new SpeechSynthesisUtterance(seg.text);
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
    utterance.onboundary = (e) => {
      if (genRef.current !== myGen || e.name !== "word") return;
      const words = wordsRef.current;
      let w = 0;
      for (let k = 0; k < words.length; k++) {
        if (words[k].start <= e.charIndex) w = k;
        else break;
      }
      setActiveWord(w);
    };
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
      speak(0);
    } else {
      speak(indexRef.current);
    }
  }

  function jump(i: number) {
    const clamped = Math.min(Math.max(i, 0), segments.length - 1);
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

  if (segments.length === 0) return null;

  const current = segments[Math.min(index, segments.length - 1)];
  const words = status === "idle" && index === 0 ? wordsOf(current.text) : wordsRef.current.length ? wordsRef.current : wordsOf(current.text);

  return (
    <>
      <button
        type="button"
        onClick={start}
        className="stencil rounded border border-accent px-4 py-2 text-xs tracking-widest text-accent-strong transition-colors hover:bg-accent hover:text-background"
      >
        ▶ Watch AI Reporter
      </button>

      {open && (
        <div
          // Matches IncidentBriefingPlayer's z-[1100] — kept above Leaflet's
          // z-index-1000 panes/controls for consistency, in case this ever
          // shares a page with the trending map.
          className="fixed inset-0 z-[1100] flex items-center justify-center bg-black/90 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="AI reporter"
        >
          <div className="relative flex w-full max-w-3xl flex-col overflow-hidden rounded border border-border bg-background shadow-2xl">
            <button
              type="button"
              onClick={close}
              aria-label="Close AI reporter"
              className="absolute right-3 top-3 z-20 rounded border border-border bg-background/70 px-2 py-1 font-mono text-xs text-muted hover:border-danger hover:text-danger"
            >
              ✕
            </button>

            <div className="relative aspect-video w-full overflow-hidden bg-[radial-gradient(ellipse_80%_80%_at_50%_30%,_#21261a,_#0a0c08)]">
              {/* Studio HUD bug + status badge */}
              <div className="absolute left-3 top-3 font-mono text-[10px] tracking-widest text-muted">
                <span className="stencil text-foreground">FG Intel News</span>
              </div>
              <div className="absolute right-3 top-3 flex items-center gap-1.5 font-mono text-[10px] text-muted">
                <span className={`h-1.5 w-1.5 rounded-full bg-danger ${status === "playing" ? "animate-pulse" : ""}`} />
                AI REPORTER · EXPERIMENTAL
              </div>

              {/* Abstract avatar: a glowing ring with audio-reactive bars standing in for a mouth */}
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-4">
                <div className="relative flex h-32 w-32 items-center justify-center rounded-full border border-accent/50 bg-accent/10 shadow-[0_0_40px_rgba(138,154,91,0.25)]">
                  <div className="flex items-end gap-1.5">
                    {Array.from({ length: BAR_COUNT }).map((_, i) => (
                      <span
                        key={i}
                        className="w-1.5 rounded-full bg-accent-strong"
                        style={{
                          height: 28,
                          transformOrigin: "bottom",
                          transform: status === "playing" ? undefined : "scaleY(0.25)",
                          animationName: status === "playing" ? "waveform-bar" : "none",
                          animationDuration: `${0.5 + i * 0.12}s`,
                          animationDelay: `${i * 0.07}s`,
                          animationIterationCount: "infinite",
                          animationTimingFunction: "ease-in-out",
                        }}
                      />
                    ))}
                  </div>
                </div>
                <p className="stencil max-w-md truncate px-6 text-center text-xs tracking-widest text-muted">
                  {title}
                </p>
              </div>

              {/* Lower-third karaoke captions */}
              <div className="absolute inset-x-0 bottom-0 flex flex-col gap-1.5 border-t border-accent/30 bg-background/80 p-4">
                <div className="flex items-center gap-2">
                  <span className="stencil rounded bg-accent px-1.5 py-0.5 text-[9px] font-semibold tracking-widest text-background">
                    {REGION_LABELS[region]}
                  </span>
                  {country && (
                    <span className="font-mono text-[10px] uppercase tracking-widest text-gold">{country}</span>
                  )}
                </div>
                <span className="stencil text-[9px] tracking-widest text-gold">{current.label}</span>
                <p className="text-sm leading-relaxed text-foreground sm:text-base">
                  {words.map((w, i) => (
                    <span
                      key={i}
                      className={i === activeWord && status === "playing" ? "rounded bg-accent px-0.5 text-background" : ""}
                    >
                      {w.text}
                      {i < words.length - 1 ? " " : ""}
                    </span>
                  ))}
                </p>
              </div>
            </div>

            {/* Transport controls */}
            <div className="flex items-center gap-2 border-t border-border bg-panel px-3 py-2">
              <button
                type="button"
                onClick={() => jump(index - 1)}
                disabled={index === 0}
                aria-label="Previous section"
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
                disabled={index >= segments.length - 1}
                aria-label="Next section"
                className="rounded border border-border px-2 py-1 text-xs text-muted hover:border-accent hover:text-accent-strong disabled:opacity-30"
              >
                ⏭
              </button>

              <div className="ml-2 flex flex-1 items-center gap-1">
                {segments.map((seg, i) => (
                  <button
                    key={seg.label}
                    type="button"
                    onClick={() => jump(i)}
                    aria-label={`Jump to ${seg.label}`}
                    className="h-1.5 flex-1 rounded-full transition-colors"
                    style={{ backgroundColor: i <= index ? "var(--accent)" : "var(--border)" }}
                  />
                ))}
              </div>

              <span className="hidden font-mono text-[10px] text-muted sm:inline">
                {status === "done" ? "Report complete" : "Test build"}
              </span>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
