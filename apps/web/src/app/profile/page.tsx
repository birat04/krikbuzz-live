"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { LoadingCard } from "../../components/ui/StateViews";
import { useAuthStore } from "../../store/authStore";

export default function ProfilePage() {
  const router = useRouter();
  const { user, hydrated } = useAuthStore();

  useEffect(() => {
    if (hydrated && !user) {
      router.replace("/login");
    }
  }, [hydrated, user, router]);

  if (!hydrated || !user) {
    return (
      <div className="mx-auto max-w-2xl px-4 py-8">
        <LoadingCard label="Checking session..." />
      </div>
    );
  }

  return (
    <main className="mx-auto max-w-2xl px-4 py-8">
      <section className="rounded-xl border border-slate-800 bg-[#0d1424] p-6">
        <h1 className="text-xl font-bold text-white">Your Profile</h1>
        <dl className="mt-4 space-y-3 text-sm">
          <div className="flex justify-between border-b border-slate-800 pb-2">
            <dt className="text-slate-400">Name</dt>
            <dd className="font-medium text-white">{user.name}</dd>
          </div>
          <div className="flex justify-between border-b border-slate-800 pb-2">
            <dt className="text-slate-400">Email</dt>
            <dd className="font-medium text-white">{user.email}</dd>
          </div>
          <div className="flex justify-between">
            <dt className="text-slate-400">Role</dt>
            <dd className="rounded bg-[#00e676]/15 px-2 py-0.5 text-xs font-semibold uppercase text-[#00e676]">
              {user.role}
            </dd>
          </div>
        </dl>
      </section>
    </main>
  );
}
