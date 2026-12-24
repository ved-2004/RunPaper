"use client";

import Link from "next/link";
import { Cpu } from "lucide-react";

const LAST_UPDATED = "December 24, 2026";
const CONTACT_EMAIL = "privacy@runpaper.app";

export default function PrivacyPage() {
  return (
    <div className="min-h-screen bg-background">
      {/* Simple top nav */}
      <header className="sticky top-0 z-40 border-b border-border bg-background/95 backdrop-blur">
        <div className="max-w-3xl mx-auto px-6 h-14 flex items-center justify-between">
          <Link href="/" className="flex items-center gap-2">
            <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-primary">
              <Cpu className="h-3.5 w-3.5 text-primary-foreground" />
            </div>
            <span className="text-sm font-semibold">RunPaper</span>
          </Link>
          <nav className="flex items-center gap-4 text-sm text-muted-foreground">
            <Link href="/terms" className="hover:text-foreground transition-colors">Terms</Link>
            <Link href="/" className="hover:text-foreground transition-colors">Home</Link>
          </nav>
        </div>
      </header>

      <main className="max-w-3xl mx-auto px-6 py-12">
        <h1 className="text-3xl font-bold tracking-tight mb-2">Privacy Policy</h1>
        <p className="text-sm text-muted-foreground mb-10">Last updated: {LAST_UPDATED}</p>

        <div className="prose prose-sm dark:prose-invert max-w-none space-y-8 text-sm leading-relaxed text-foreground/90">

          <section>
            <h2 className="text-base font-semibold mb-3">1. What RunPaper does</h2>
            <p>
              RunPaper helps you learn machine learning by implementing research papers. You pick a
              paper (an arXiv link or a PDF you upload), and RunPaper reads it and builds graded coding
              exercises, a reference implementation, an architecture diagram, and a chat that answers
              questions with page citations. Your code runs in an isolated sandbox, and you can track
              progress, review quiz questions, share a progress page, and export your work. This
              policy explains what data we collect, how we use it, and your choices.
            </p>
          </section>

          <section>
            <h2 className="text-base font-semibold mb-3">2. Data we collect</h2>
            <ul className="list-disc pl-5 space-y-2">
              <li>
                <strong>Account information.</strong> When you sign in with Google, we store your
                Google user ID, display name, email address, profile picture URL, and sign-in times
                in our database. We use this to run your account and associate your work with it.
              </li>
              <li>
                <strong>Uploaded PDFs.</strong> When you upload a paper, the PDF is stored in our
                file storage for up to 30 days and then deleted automatically.
              </li>
              <li>
                <strong>Paper content.</strong> To analyze a paper, we send the complete PDF (text,
                figures, tables, and appendices) to our AI providers. We also store the paper&apos;s
                extracted text, page by page, so that chat and exercise generation can quote the paper
                with page numbers. This text is part of the shared analysis described below and is kept
                after the uploaded PDF is deleted.
              </li>
              <li>
                <strong>Analysis results and paper fingerprints.</strong> We calculate a SHA-256 hash
                of uploaded PDF bytes, or use the arXiv ID, to recognize a paper we have already
                processed. Generated results (summary, code, diagram, exercises, and the stored paper
                text) are kept in a shared cache and reused when another user submits the same paper.
                Other users never receive your account details, your code, or your chat messages.
              </li>
              <li>
                <strong>Practice data.</strong> For each exercise we store your latest submitted code
                (up to 60,000 characters), test results, number of attempts, and whether you used a
                hint or viewed the solution. We also store quiz and daily-review results and a daily
                activity count (runs, passes, reviews) used for your streak.
              </li>
              <li>
                <strong>Code you run.</strong> When you run tests, your code is executed in an
                isolated sandbox with no internet access. When you ask for a hint or the tutor, your
                code and the exercise are sent to an AI provider to generate feedback.
              </li>
              <li>
                <strong>Chat messages.</strong> Questions you ask in the Chat tab, with recent chat
                history and the stored paper text, are sent to an AI provider for an answer. RunPaper
                does not save chat history in its database; it stays in your current browser page.
              </li>
              <li>
                <strong>Public progress pages.</strong> Only if you create a share link, we store the
                display name you choose and show, on a public page, the paper, the exercises you passed,
                and where you used hints or the solution. The page never shows your code or email. You
                can revoke the link at any time.
              </li>
              <li>
                <strong>Feedback.</strong> If you send feedback, we store your message with your
                account so we can respond.
              </li>
              <li>
                <strong>Usage logs.</strong> Our servers log the HTTP method, path, response status,
                and latency of each request (not request bodies), and the AI model and token counts
                used for each paper. Logs are generally kept for up to 30 days and are used for
                debugging, cost control, and abuse detection.
              </li>
            </ul>
            <p className="mt-2">
              We do not use cookies for tracking or advertising, and we do not use analytics or
              advertising scripts. Your sign-in session is kept in your browser&apos;s local storage.
            </p>
          </section>

          <section>
            <h2 className="text-base font-semibold mb-3">3. Third-party services</h2>
            <ul className="list-disc pl-5 space-y-2">
              <li>
                <strong>Anthropic</strong> — Our main AI provider (Claude). We send paper PDFs, chat
                messages, and exercise code for analysis, code generation, chat, hints, and tutoring.
                Anthropic&apos;s{" "}
                <a href="https://www.anthropic.com/legal/privacy" target="_blank" rel="noopener noreferrer"
                  className="text-primary underline underline-offset-2">privacy policy</a> governs their handling of API data. By default, Anthropic
                does not train on API data.
              </li>
              <li>
                <strong>Google Gemini</strong> — A backup AI provider for reading papers, used when the
                main provider is unavailable or returns an unusable answer. Google&apos;s{" "}
                <a href="https://ai.google.dev/gemini-api/terms" target="_blank" rel="noopener noreferrer"
                  className="text-primary underline underline-offset-2">Gemini API terms</a> govern its handling of API data.
              </li>
              <li>
                <strong>OpenAI</strong> — A backup AI provider for the same tasks. OpenAI&apos;s{" "}
                <a href="https://openai.com/policies/privacy-policy/" target="_blank" rel="noopener noreferrer"
                  className="text-primary underline underline-offset-2">privacy policy</a> governs its handling of API data.
              </li>
              <li>
                <strong>Supabase</strong> — Database and file storage. Data is stored in the United
                States (AWS us-west-2, Oregon). See{" "}
                <a href="https://supabase.com/privacy" target="_blank" rel="noopener noreferrer"
                  className="text-primary underline underline-offset-2">Supabase&apos;s privacy policy</a>.
              </li>
              <li>
                <strong>Google Cloud</strong> — Hosts our servers and the sandbox that runs your
                exercise code, in the United States.
              </li>
              <li>
                <strong>Google OAuth</strong> — Sign-in is handled by Google. We receive only the
                standard OpenID Connect profile (name, email, picture). Google&apos;s{" "}
                <a href="https://policies.google.com/privacy" target="_blank" rel="noopener noreferrer"
                  className="text-primary underline underline-offset-2">privacy policy</a> applies to the sign-in flow.
              </li>
              <li>
                <strong>Sentry (if enabled)</strong> — Error monitoring. Error reports may include stack
                traces and request metadata but not paper content or your code.
              </li>
              <li>
                <strong>arXiv</strong> — When you import a paper by arXiv link, we download the PDF
                from <code>arxiv.org</code>. No personal data is sent to arXiv.
              </li>
            </ul>
          </section>

          <section>
            <h2 className="text-base font-semibold mb-3">4. How we use your data</h2>
            <ul className="list-disc pl-5 space-y-2">
              <li>To read papers you submit and build exercises, code, diagrams, and chat answers.</li>
              <li>To run and grade your code, give hints, and track your progress and streak.</li>
              <li>To authenticate you and associate papers and progress with your account.</li>
              <li>To manage your credit balance and respond to feedback.</li>
              <li>To debug errors, control costs, and detect abuse.</li>
            </ul>
            <p className="mt-2">
              We do not sell or rent your data, share it with third parties beyond the services listed
              above, or use it for advertising.
            </p>
          </section>

          <section>
            <h2 className="text-base font-semibold mb-3">5. Data retention</h2>
            <ul className="list-disc pl-5 space-y-2">
              <li>Uploaded PDFs: deleted within 30 days of upload.</li>
              <li>Shared analysis results, stored paper text, and fingerprints: kept as a reusable cache with no fixed deletion period.</li>
              <li>Account, practice, and feedback data: kept until you ask us to delete your account.</li>
              <li>Public progress pages: available until you revoke the link or delete your account.</li>
              <li>Application logs: generally kept for up to 30 days, subject to hosting and security requirements.</li>
            </ul>
          </section>

          <section>
            <h2 className="text-base font-semibold mb-3">6. Your rights</h2>
            <p>
              You may ask us to delete your account and the data linked to it (including your practice
              data, code, and share links) at any time by emailing{" "}
              <a href={`mailto:${CONTACT_EMAIL}`} className="text-primary underline underline-offset-2">
                {CONTACT_EMAIL}
              </a>. We will respond within 30 days.
            </p>
            <p className="mt-2">
              You can remove individual papers from your dashboard at any time. This removes your
              account&apos;s link to the paper. The shared analysis cache and paper fingerprint, which
              contain no account data, may remain so that RunPaper does not process the same paper again.
            </p>
          </section>

          <section>
            <h2 className="text-base font-semibold mb-3">7. Security</h2>
            <p>
              Data at rest is encrypted by Supabase (AES-256), and data in transit is encrypted with
              TLS. PDFs are served through short-lived signed URLs. Exercise code runs in a sandbox
              with no internet access and no access to our keys. Requests are rate-limited to prevent
              abuse. No system is perfectly secure, so please do not upload documents that contain
              sensitive personal or confidential information.
            </p>
          </section>

          <section>
            <h2 className="text-base font-semibold mb-3">8. Children</h2>
            <p>
              RunPaper is not directed at children under 13. We do not knowingly collect personal
              information from children.
            </p>
          </section>

          <section>
            <h2 className="text-base font-semibold mb-3">9. Changes to this policy</h2>
            <p>
              We may update this policy from time to time. Material changes will be noted at the
              top of this page with a new &ldquo;Last updated&rdquo; date. Continued use of the
              service after changes constitutes acceptance of the revised policy.
            </p>
          </section>

          <section>
            <h2 className="text-base font-semibold mb-3">10. Contact</h2>
            <p>
              Questions about this privacy policy? Email us at{" "}
              <a href={`mailto:${CONTACT_EMAIL}`} className="text-primary underline underline-offset-2">
                {CONTACT_EMAIL}
              </a>.
            </p>
          </section>

        </div>
      </main>

      <footer className="border-t border-border mt-12 py-6">
        <div className="max-w-3xl mx-auto px-6 flex flex-wrap items-center justify-between gap-4 text-xs text-muted-foreground">
          <span>© {new Date().getFullYear()} RunPaper</span>
          <div className="flex gap-4">
            <Link href="/privacy" className="hover:text-foreground transition-colors font-medium">Privacy</Link>
            <Link href="/terms" className="hover:text-foreground transition-colors">Terms</Link>
            <Link href="/" className="hover:text-foreground transition-colors">Home</Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
