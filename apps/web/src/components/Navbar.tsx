"use client";

import { Activity, LogOut, Shield, User } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { api } from "../lib/api";
import { useAuthStore } from "../store/authStore";

export function Navbar() {
  const pathname = usePathname();
  const router = useRouter();
  const { user, token, clearAuth } = useAuthStore();

  const handleLogout = async () => {
    if (token) {
      await api.logout(token).catch(() => {});
    }
    clearAuth();
    router.push("/");
  };

  const navLinkClass = (active: boolean) =>
    `rounded-lg px-3 py-1.5 text-sm font-medium transition-colors motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-[#00e676] ${
      active
        ? "bg-[#00e676]/15 text-[#00e676]"
        : "text-slate-300 hover:bg-slate-800/70 hover:text-white"
    }`;

  return (
    <header className="sticky top-0 z-40 border-b border-slate-800/80 bg-[#070b14]/95 backdrop-blur">
      <nav
        aria-label="Primary navigation"
        className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3"
      >
        <div className="flex items-center gap-4">
          <Link
            href="/"
            className="flex items-center gap-2 text-white focus-visible:outline-2 focus-visible:outline-[#00e676]"
          >
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-[#00e676] text-[#070b14]">
              <Activity className="h-4 w-4" aria-hidden="true" />
            </span>
            <span className="text-lg font-bold tracking-tight">
              Krikbuzz <span className="text-[#00e676]">Live</span>
            </span>
          </Link>

          <div className="flex items-center gap-1">
            <Link href="/" className={navLinkClass(pathname === "/")}>
              Match Centre
            </Link>
            <Link
              href="/matches/demo"
              className={navLinkClass(pathname.startsWith("/matches/"))}
            >
              Live Dashboard
            </Link>
            {user?.role === "admin" && (
              <Link
                href="/admin"
                className={navLinkClass(pathname === "/admin")}
              >
                <span className="inline-flex items-center gap-1.5">
                  <Shield className="h-3.5 w-3.5" aria-hidden="true" />
                  Admin
                </span>
              </Link>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2">
          {user ? (
            <>
              <Link
                href="/profile"
                className="inline-flex items-center gap-2 rounded-lg border border-slate-800 bg-[#0d1424] px-3 py-1.5 text-sm text-slate-200 hover:border-slate-700 focus-visible:outline-2 focus-visible:outline-[#00e676]"
              >
                <User className="h-3.5 w-3.5 text-[#00e676]" aria-hidden="true" />
                <span>{user.name}</span>
                <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] uppercase tracking-wider text-slate-300">
                  {user.role}
                </span>
              </Link>
              <button
                type="button"
                onClick={handleLogout}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-800 px-3 py-1.5 text-sm text-slate-300 hover:border-slate-700 hover:text-white focus-visible:outline-2 focus-visible:outline-[#00e676]"
              >
                <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Log Out</span>
              </button>
            </>
          ) : (
            <>
              <Link
                href="/login"
                className="rounded-lg px-3 py-1.5 text-sm font-medium text-slate-200 hover:bg-slate-800 focus-visible:outline-2 focus-visible:outline-[#00e676]"
              >
                Log In
              </Link>
              <Link
                href="/signup"
                className="rounded-lg bg-[#00e676] px-3 py-1.5 text-sm font-semibold text-[#070b14] hover:bg-[#00c864] focus-visible:outline-2 focus-visible:outline-white"
              >
                Sign Up
              </Link>
            </>
          )}
        </div>
      </nav>
    </header>
  );
}
