/**
 * Product tour content. Targets are data-tour="<name>" attributes; a step
 * whose target is not on the page is skipped, and a step without one is
 * shown in the centre. Keep each body to one or two short sentences.
 */

export type TourId = "dashboard" | "paper" | "practice";

export interface TourStep {
  target?: string;
  title: string;
  body: string;
}

export const TOURS: Record<TourId, TourStep[]> = {
  dashboard: [
    {
      title: "Welcome to RunPaper",
      body: "You learn ML here by implementing papers yourself, one small tested step at a time. This takes 30 seconds.",
    },
    {
      target: "classics",
      title: "Pick a paper",
      body: "Start with a classic. Each one becomes a short path of coding exercises, from the first building block to the full method.",
    },
    {
      target: "progress",
      title: "Your streak and progress",
      body: "Every test run and review counts toward your streak. \"Continue\" takes you back to where you stopped.",
    },
    {
      target: "nav-review",
      title: "Daily review",
      body: "After a paper's quiz, its questions come back here just before you would forget them. A few minutes a day keeps the streak.",
    },
    {
      target: "nav-upload",
      title: "Bring your own paper",
      body: "Upload any ML paper as a PDF or arXiv link. Adding a new paper uses one credit.",
    },
    {
      target: "tour-help",
      title: "Replay any time",
      body: "This button shows the tour for the page you are on.",
    },
  ],
  paper: [
    {
      target: "tab-brief",
      title: "Start with the Brief",
      body: "The paper's claims and settings, each with the page and exact sentence it comes from.",
    },
    {
      target: "tab-practice",
      title: "Then implement it yourself",
      body: "Practice turns this paper into exercises with tests. This is where the learning happens.",
    },
    {
      target: "tab-code",
      title: "A reference implementation",
      body: "Full code that already ran in a sandbox. Look here after you try, not before.",
    },
    {
      target: "tab-chat",
      title: "Ask anything",
      body: "Chat answers questions about the whole paper and cites the pages it used.",
    },
  ],
  practice: [
    {
      target: "practice-path",
      title: "Your path through the paper",
      body: "Exercises go from warm-up to stretch. The quiz at the end checks why the paper does what it does.",
    },
    {
      target: "practice-task",
      title: "Read the task",
      body: "What to build, the equation, and the sentences from the paper it implements. \"Your code must\" lists what the tests check.",
    },
    {
      target: "practice-editor",
      title: "Write the code",
      body: "Fill in the parts marked TODO(you), then press Run tests or ⌘/Ctrl + Enter. Tests run in a sandbox in a second or two.",
    },
    {
      target: "practice-help",
      title: "Stuck?",
      body: "Show a written hint, or ask the tutor: it runs your code and explains the failure without writing the answer for you.",
    },
    {
      target: "practice-share",
      title: "Show your work",
      body: "Export your code and tests as a portfolio repo, or share a progress card on LinkedIn.",
    },
  ],
};
