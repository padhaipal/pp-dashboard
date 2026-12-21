// TEMPORARY(field-worker): part of the temporary worker dashboard. Remove with
// src/app/field-worker and public/field-worker.
import { auth } from "@/auth";
import { redirect } from "next/navigation";
import Link from "next/link";
import { SignOutButton } from "../../dashboard/sign-out-button";
import { ActivityConsole } from "./activity-console";

// Managers (devs) only: what each field worker did, and their claims and leave
// to approve or reject.
export default async function FieldWorkerActivityPage() {
  const session = await auth();
  if (!session) redirect("/login");
  if (session.user.role !== "dev") redirect("/dashboard");

  return (
    <div className="min-h-screen bg-zinc-50 p-6">
      <div className="max-w-6xl mx-auto">
        <div className="flex items-center justify-between mb-6">
          <h1 className="text-xl font-semibold text-zinc-900">Field workers</h1>
          <div className="flex items-center gap-4 text-sm text-zinc-500">
            <span>
              {session.user.external_id} ({session.user.role})
            </span>
            <a href="/field-worker" className="underline hover:text-zinc-900">
              Worker app
            </a>
            <Link href="/dashboard" className="underline hover:text-zinc-900">
              Dashboard
            </Link>
            <SignOutButton />
          </div>
        </div>
        <ActivityConsole />
      </div>
    </div>
  );
}
