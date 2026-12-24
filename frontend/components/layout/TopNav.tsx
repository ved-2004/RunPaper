"use client";

import { CircleHelp, Moon, Sun, Coins } from "lucide-react";
import { Button } from "@/components/ui/button";
import { SidebarTrigger } from "@/components/ui/sidebar";
import { Separator } from "@/components/ui/separator";
import { useTheme } from "next-themes";
import {
  Breadcrumb, BreadcrumbItem, BreadcrumbLink,
  BreadcrumbList, BreadcrumbPage, BreadcrumbSeparator,
} from "@/components/ui/breadcrumb";
import { usePathname, useRouter } from "next/navigation";
import { useAuth } from "@/contexts/AuthContext";
import { useTour } from "@/components/onboarding/Tour";

const routeNames: Record<string, string> = {
  "/dashboard": "Practice",
  "/review": "Daily review",
  "/upload": "Upload Paper",
  "/settings": "Settings",
  "/feedback": "Get more credits",
};

export function TopNav() {
  const { theme, setTheme } = useTheme();
  const pathname = usePathname();
  const router = useRouter();
  const { user } = useAuth();
  const tour = useTour();
  const currentRoute =
    routeNames[pathname] ||
    (pathname.startsWith("/papers/") ? "Paper Results" : "Dashboard");

  return (
    <header className="flex h-14 items-center gap-3 border-b border-border bg-card/50 px-4">
      <SidebarTrigger className="h-8 w-8" title="Toggle sidebar" />
      <Separator orientation="vertical" className="h-5" />

      <Breadcrumb>
        <BreadcrumbList>
          <BreadcrumbItem>
            <BreadcrumbLink href="/" className="text-xs text-muted-foreground">
              RunPaper
            </BreadcrumbLink>
          </BreadcrumbItem>
          <BreadcrumbSeparator />
          <BreadcrumbItem>
            <BreadcrumbPage className="text-xs font-medium">{currentRoute}</BreadcrumbPage>
          </BreadcrumbItem>
        </BreadcrumbList>
      </Breadcrumb>

      <div className="flex-1" />

      {/* Credits chip — only shown for signed-in users */}
      {user && (
        <button
          onClick={() => router.push("/feedback")}
          title="Get more credits"
          className="flex items-center gap-1.5 rounded-full border border-border bg-card px-3 py-1 text-xs font-medium transition-colors hover:border-primary/40 hover:bg-accent hover:text-accent-foreground"
        >
          <Coins className="h-3.5 w-3.5 text-primary" />
          {user.unlimited_credits ? (
            <span>Unlimited</span>
          ) : (
            <>
              <span>{user.credits ?? 0}</span>
              <span className="text-muted-foreground hidden sm:inline">credits</span>
            </>
          )}
        </button>
      )}

      <Button
        variant="ghost"
        size="icon"
        className="h-8 w-8"
        title={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
        aria-label="Toggle theme"
        onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
      >
        <Sun className="h-4 w-4 rotate-0 scale-100 transition-transform dark:-rotate-90 dark:scale-0" />
        <Moon className="absolute h-4 w-4 rotate-90 scale-0 transition-transform dark:rotate-0 dark:scale-100" />
      </Button>

      {tour.current && (
        <Button
          variant="ghost"
          size="icon"
          className="h-8 w-8"
          data-tour="tour-help"
          title="Show me around this page"
          aria-label="Show me around this page"
          onClick={() => tour.current && tour.start(tour.current)}
        >
          <CircleHelp className="h-4 w-4" />
        </Button>
      )}

    </header>
  );
}
