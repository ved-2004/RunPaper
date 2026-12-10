/**
 * Server-safe fetch of a public share card (used by /s/[token] and its OG image).
 * No auth, no browser APIs. Returns null for unknown or revoked links.
 */
import { API_BASE_URL } from "./config";
import type { ShareCard } from "@/types/practice";

const TOKEN = /^[A-Za-z0-9_-]{12,40}$/;

export async function fetchShareCard(token: string): Promise<ShareCard | null> {
  if (!TOKEN.test(token)) return null;
  try {
    const res = await fetch(`${API_BASE_URL}/api/share/${token}`, { next: { revalidate: 60 } });
    if (!res.ok) return null;
    return (await res.json()) as ShareCard;
  } catch {
    return null;
  }
}

export const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL ?? "https://runpaper.app";

export function shareHeadline(card: ShareCard): string {
  const short = card.track_title?.replace(/^Implement(ing)?\s+/i, "").replace(/\s+from scratch$/i, "");
  const verb = card.total > 0 && card.passed === card.total ? "Implemented" : "Implementing";
  return `${verb} ${short || card.paper.title || "an ML paper"} from scratch`;
}
