"use client";

/**
 * A small product tour: spotlights one element at a time with a short card.
 *
 * - Pages call useAutoTour(id). A tour runs automatically once per browser
 *   (localStorage), and only one runs at a time; others wait their turn.
 * - The "?" button in the top bar replays the tour for the current page.
 * - Targets are elements with data-tour="<name>". A step whose target is not
 *   on the page is skipped; a step without a target is shown centred.
 * - Keyboard: → / Enter next, ← back, Esc closes.
 */

import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { TOURS, type TourId } from "@/lib/tours";
import { cn } from "@/lib/utils";

const DONE_KEY = (id: TourId) => `runpaper:tour:${id}:done`;
const PAD = 6;
const CARD_W = 320;

interface TourContextValue {
  start: (id: TourId) => void;
  autoStart: (id: TourId) => void;
  register: (id: TourId) => () => void;
  /** The innermost tour registered on the current page (for the replay button). */
  current: TourId | null;
}

const TourContext = createContext<TourContextValue | null>(null);

export function useTour() {
  const ctx = useContext(TourContext);
  if (!ctx) throw new Error("useTour must be used inside TourProvider");
  return ctx;
}

/** Register this page's tour (for the replay button) and run it once for new users. */
export function useAutoTour(id: TourId, enabled = true) {
  const ctx = useContext(TourContext);
  useEffect(() => {
    if (!ctx || !enabled) return;
    const unregister = ctx.register(id);
    ctx.autoStart(id);
    return unregister;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, enabled]);
}

/** Drop-in for places where a hook cannot be called (after early returns). */
export function AutoTour({ id, enabled = true }: { id: TourId; enabled?: boolean }) {
  useAutoTour(id, enabled);
  return null;
}

export function TourProvider({ children }: { children: React.ReactNode }) {
  const [active, setActive] = useState<TourId | null>(null);
  const [queue, setQueue] = useState<TourId[]>([]);
  const [registered, setRegistered] = useState<TourId[]>([]);
  const current = registered[registered.length - 1] ?? null;

  const register = useCallback((id: TourId) => {
    setRegistered((r) => [...r, id]);
    return () =>
      setRegistered((r) => {
        const i = r.lastIndexOf(id);
        return i < 0 ? r : [...r.slice(0, i), ...r.slice(i + 1)];
      });
  }, []);

  const start = useCallback((id: TourId) => setActive(id), []);
  const autoStart = useCallback((id: TourId) => {
    if (typeof window === "undefined" || localStorage.getItem(DONE_KEY(id))) return;
    setQueue((q) => (q.includes(id) ? q : [...q, id]));
  }, []);

  // Start the next queued tour once nothing is running. A short delay lets the page settle.
  useEffect(() => {
    if (active || queue.length === 0) return;
    const t = setTimeout(() => {
      setQueue(([next, ...rest]) => {
        if (next && !localStorage.getItem(DONE_KEY(next))) setActive(next);
        return rest;
      });
    }, 700);
    return () => clearTimeout(t);
  }, [active, queue]);

  const finish = useCallback(() => {
    if (active) localStorage.setItem(DONE_KEY(active), "1");
    setActive(null);
  }, [active]);

  const value = useMemo(() => ({ start, autoStart, register, current }), [start, autoStart, register, current]);

  return (
    <TourContext.Provider value={value}>
      {children}
      {active && <TourOverlay key={active} id={active} onClose={finish} />}
    </TourContext.Provider>
  );
}

type Rect = { top: number; left: number; width: number; height: number };

function findTarget(name: string | undefined): HTMLElement | null {
  if (!name) return null;
  const all = Array.from(document.querySelectorAll<HTMLElement>(`[data-tour="${name}"]`));
  // Prefer a visible one (the same anchor can exist in hidden mobile/desktop variants).
  return all.find((el) => el.getClientRects().length > 0) ?? null;
}

function TourOverlay({ id, onClose }: { id: TourId; onClose: () => void }) {
  const steps = TOURS[id];
  const [index, setIndex] = useState(0);
  const [rect, setRect] = useState<Rect | null>(null);
  const [view, setView] = useState({ w: 0, h: 0 });
  const direction = useRef(1);
  const step = steps[index];

  const go = useCallback((delta: number) => {
    direction.current = delta;
    setIndex((i) => i + delta);
  }, []);

  // Measure the target; skip steps whose target is missing.
  useLayoutEffect(() => {
    if (!step) {
      onClose();
      return;
    }
    const el = findTarget(step.target);
    if (step.target && !el) {
      if (index + direction.current < 0 || index + direction.current >= steps.length) onClose();
      else setIndex((i) => i + direction.current);
      return;
    }
    const measure = () => {
      setView({ w: window.innerWidth, h: window.innerHeight });
      if (!el) return setRect(null);
      const r = el.getBoundingClientRect();
      setRect({ top: r.top - PAD, left: r.left - PAD, width: r.width + PAD * 2, height: r.height + PAD * 2 });
    };
    el?.scrollIntoView({ block: "center", inline: "nearest", behavior: "smooth" });
    measure();
    const late = setTimeout(measure, 350); // after smooth scroll
    window.addEventListener("resize", measure);
    window.addEventListener("scroll", measure, true);
    return () => {
      clearTimeout(late);
      window.removeEventListener("resize", measure);
      window.removeEventListener("scroll", measure, true);
    };
  }, [index, step, steps.length, onClose]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      else if (e.key === "ArrowRight" || e.key === "Enter") {
        e.preventDefault();
        if (index >= steps.length - 1) onClose();
        else go(1);
      } else if (e.key === "ArrowLeft" && index > 0) go(-1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [index, steps.length, go, onClose]);

  if (!step || typeof document === "undefined") return null;

  const cardStyle = placeCard(rect, view);

  return createPortal(
    <div className="fixed inset-0 z-[100]" role="dialog" aria-modal="true" aria-label={`Tour: ${step.title}`}>
      {/* Click outside does nothing, so a stray click does not lose the tour. */}
      <div className="absolute inset-0" />
      {rect ? (
        <div
          className="pointer-events-none absolute rounded-lg ring-2 ring-primary transition-all duration-300"
          style={{ ...rect, boxShadow: "0 0 0 9999px rgba(15, 23, 42, 0.55)" }}
        />
      ) : (
        <div className="absolute inset-0 bg-slate-900/55" />
      )}
      <div className="absolute rounded-xl border border-border bg-card p-4 shadow-2xl transition-all duration-300" style={cardStyle}>
        <div className="mb-1.5 flex items-start justify-between gap-3">
          <p className="text-sm font-semibold leading-snug">{step.title}</p>
          <button type="button" onClick={onClose} aria-label="Close tour" className="rounded-md p-0.5 text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground">
            <X className="h-4 w-4" />
          </button>
        </div>
        <p className="text-sm leading-relaxed text-muted-foreground">{step.body}</p>
        <div className="mt-4 flex items-center justify-between gap-2">
          <div className="flex gap-1" aria-label={`Step ${index + 1} of ${steps.length}`}>
            {steps.map((_, i) => (
              <span key={i} className={cn("h-1.5 rounded-full transition-all", i === index ? "w-4 bg-primary" : "w-1.5 bg-muted-foreground/30")} />
            ))}
          </div>
          <div className="flex gap-1.5">
            {index === 0 ? (
              <Button size="sm" variant="ghost" onClick={onClose}>Skip</Button>
            ) : (
              <Button size="sm" variant="ghost" onClick={() => go(-1)}>Back</Button>
            )}
            <Button size="sm" onClick={() => (index >= steps.length - 1 ? onClose() : go(1))}>
              {index >= steps.length - 1 ? "Got it" : "Next"}
            </Button>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}

const CARD_H = 200; // generous estimate of the card's height
const GAP = 12;

/** First placement that fits on screen without covering the target: below, above, right, left. */
function placeCard(rect: Rect | null, view: { w: number; h: number }): React.CSSProperties {
  if (!rect) return { top: "50%", left: "50%", transform: "translate(-50%, -50%)", width: CARD_W };
  const clampX = (x: number) => Math.min(Math.max(GAP, x), view.w - CARD_W - GAP);
  const clampY = (y: number) => Math.min(Math.max(GAP, y), view.h - CARD_H - GAP);
  const centreX = clampX(rect.left + rect.width / 2 - CARD_W / 2);
  const centreY = clampY(rect.top + rect.height / 2 - CARD_H / 2);
  const candidates = [
    { fits: rect.top + rect.height + GAP + CARD_H <= view.h, top: rect.top + rect.height + GAP, left: centreX },
    { fits: rect.top - GAP - CARD_H >= 0, top: rect.top - GAP - CARD_H, left: centreX },
    { fits: rect.left + rect.width + GAP + CARD_W <= view.w, top: centreY, left: rect.left + rect.width + GAP },
    { fits: rect.left - GAP - CARD_W >= 0, top: centreY, left: rect.left - GAP - CARD_W },
  ];
  const pick = candidates.find((c) => c.fits) ?? { top: view.h - CARD_H - GAP, left: centreX };
  return { top: pick.top, left: pick.left, width: CARD_W };
}
