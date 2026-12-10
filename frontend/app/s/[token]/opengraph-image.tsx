import { ImageResponse } from "next/og";
import { fetchShareCard, shareHeadline } from "@/lib/shareCard";

export const size = { width: 1200, height: 630 };
export const contentType = "image/png";
export const alt = "RunPaper progress card";

const GREEN = "#2f7d5b";

export default async function Image({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const card = await fetchShareCard(token);

  if (!card) {
    return new ImageResponse(
      (
        <div style={{ width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "center", background: "#fff", fontSize: 64, fontWeight: 700 }}>
          RunPaper
        </div>
      ),
      size,
    );
  }

  const shown = card.exercises.slice(0, 5);
  const hidden = card.exercises.length - shown.length;

  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", background: "#ffffff", padding: "56px 64px", fontFamily: "sans-serif" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: 26, color: "#6b7280" }}>
          <span>{card.display_name}</span>
          <span style={{ color: GREEN, fontWeight: 700 }}>RunPaper</span>
        </div>

        <div style={{ display: "flex", marginTop: 18, fontSize: 58, fontWeight: 800, color: "#111827", lineHeight: 1.1 }}>
          {shareHeadline(card)}
        </div>
        <div style={{ display: "flex", marginTop: 12, fontSize: 24, color: "#6b7280" }}>
          {(card.paper.title ?? "").slice(0, 90)}
        </div>

        <div style={{ display: "flex", marginTop: 30, gap: 40 }}>
          <Big value={`${card.passed}/${card.total}`} label="exercises passing" />
          <Big value={`${card.independent}`} label="without the solution" />
          {card.quiz ? <Big value={`${card.quiz.best}/${card.quiz.total}`} label="quiz" /> : null}
        </div>

        <div style={{ display: "flex", flexDirection: "column", marginTop: 28, gap: 8 }}>
          {shown.map((ex, i) => (
            <div key={i} style={{ display: "flex", alignItems: "center", fontSize: 24, color: ex.passed ? "#111827" : "#9ca3af" }}>
              <span style={{ display: "flex", width: 34 }}>
                {ex.passed ? (
                  <svg width="22" height="22" viewBox="0 0 24 24">
                    <circle cx="12" cy="12" r="11" fill={GREEN} />
                    <path d="M7 12.5l3.2 3.2L17 9" stroke="#fff" strokeWidth="2.6" fill="none" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                ) : (
                  <svg width="22" height="22" viewBox="0 0 24 24">
                    <circle cx="12" cy="12" r="10" stroke="#d1d5db" strokeWidth="2" fill="none" />
                  </svg>
                )}
              </span>
              <span>{ex.title}</span>
              {ex.tests ? <span style={{ marginLeft: 14, fontSize: 20, color: "#9ca3af" }}>tests {ex.tests}</span> : null}
            </div>
          ))}
          {hidden > 0 ? <div style={{ display: "flex", fontSize: 20, color: "#9ca3af", marginLeft: 34 }}>+{hidden} more</div> : null}
        </div>

        <div style={{ display: "flex", marginTop: "auto", fontSize: 20, color: "#9ca3af" }}>
          Graded by tests that encode the paper&apos;s rules, run in a sandbox.
        </div>
      </div>
    ),
    size,
  );
}

function Big({ value, label }: { value: string; label: string }) {
  return (
    <div style={{ display: "flex", flexDirection: "column" }}>
      <span style={{ fontSize: 52, fontWeight: 800, color: "#111827" }}>{value}</span>
      <span style={{ fontSize: 20, color: "#6b7280" }}>{label}</span>
    </div>
  );
}
