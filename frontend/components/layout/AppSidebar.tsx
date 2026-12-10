"use client";

import { Settings, Upload, FileText, Cpu, LogOut, MessageSquarePlus, Brain } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { usePathname } from "next/navigation";
import { useAuth } from "@/contexts/AuthContext";
import {
  Sidebar, SidebarContent, SidebarGroup, SidebarGroupContent,
  SidebarGroupLabel, SidebarMenu, SidebarMenuButton, SidebarMenuItem,
  SidebarHeader, SidebarFooter, useSidebar,
} from "@/components/ui/sidebar";
import { cn } from "@/lib/utils";

const papersNav = [
  { title: "Practice", url: "/dashboard", icon: FileText, tour: "nav-practice" },
  { title: "Daily review", url: "/review", icon: Brain, tour: "nav-review" },
  { title: "Upload Paper", url: "/upload", icon: Upload, tour: "nav-upload" },
];

const systemNav = [
  { title: "Settings", url: "/settings", icon: Settings, tour: undefined },
  { title: "Get More Credits", url: "/feedback", icon: MessageSquarePlus, tour: undefined },
];

function NavItem({ url, title, icon: Icon, tour }: { url: string; title: string; icon: React.ElementType; tour?: string }) {
  const pathname = usePathname();
  const isActive = pathname === url || (url !== "/" && pathname.startsWith(url));

  return (
    <SidebarMenuItem>
      <SidebarMenuButton asChild tooltip={title}>
        <Link
          href={url}
          data-tour={tour}
          className={cn(
            "transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground",
            isActive && "bg-sidebar-accent text-sidebar-accent-foreground font-medium",
          )}
        >
          <Icon className="mr-2 h-4 w-4" />
          <span>{title}</span>
        </Link>
      </SidebarMenuButton>
    </SidebarMenuItem>
  );
}

export function AppSidebar() {
  const { state } = useSidebar();
  const collapsed = state === "collapsed";
  const { user, logout } = useAuth();
  const router = useRouter();

  const handleLogout = async () => {
    await logout();
    router.replace("/");
  };

  return (
    <Sidebar collapsible="icon">
      <SidebarHeader className={cn("p-4", collapsed && "px-2 py-3")}>
        <Link href="/" title="RunPaper home" className={cn("flex items-center gap-2.5 rounded-lg px-1 transition-opacity hover:opacity-85", collapsed && "justify-center px-0")}>
          {/* Fixed square: never stretched by the 48px collapsed rail. */}
          <div className="flex aspect-square h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary shadow-sm">
            <Cpu className="h-4 w-4 text-primary-foreground" />
          </div>
          {!collapsed && (
            <div className="flex min-w-0 flex-col">
              <span className="text-sm font-semibold tracking-tight text-foreground">RunPaper</span>
              <span className="truncate text-[10px] text-muted-foreground">Learn ML by implementing papers</span>
            </div>
          )}
        </Link>
      </SidebarHeader>

      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupLabel>Learn</SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>
              {papersNav.map((item) => <NavItem key={item.url} {...item} />)}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>

        <SidebarGroup>
          <SidebarGroupLabel>System</SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>
              {systemNav.map((item) => <NavItem key={item.url} {...item} />)}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>

      <SidebarFooter className="p-3">
        {user ? (
          /* Signed-in — user chip + logout */
          <div className={cn(
            "flex items-center gap-2 rounded-lg px-2 py-2",
            collapsed && "justify-center px-0",
          )}>
            {/* Avatar */}
            <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-primary text-[11px] font-semibold text-primary-foreground uppercase select-none">
              {user.name?.[0] ?? user.email?.[0] ?? "?"}
            </div>
            {!collapsed && (
              <>
                <div className="flex-1 min-w-0">
                  <p className="text-xs font-medium truncate leading-tight">{user.name}</p>
                  <p className="text-[10px] text-muted-foreground truncate leading-tight">{user.email}</p>
                </div>
                <button
                  onClick={handleLogout}
                  title="Sign out"
                  className="shrink-0 rounded-md p-1.5 text-muted-foreground hover:text-foreground hover:bg-sidebar-accent transition-colors"
                >
                  <LogOut className="h-3.5 w-3.5" />
                </button>
              </>
            )}
          </div>
        ) : null}
      </SidebarFooter>
    </Sidebar>
  );
}
