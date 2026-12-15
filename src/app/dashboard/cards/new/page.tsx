import Link from "next/link";
import { redirect } from "next/navigation";
import { getUser } from "@/lib/auth";
import { CardBuilder } from "../_builder/card-builder";
import { saveDraft } from "../drafts/actions";
import { saveCard } from "./actions";

export default async function NewCardPage() {
  const user = await getUser();
  // The proxy only checks that a session cookie exists, so this is the real
  // check: an invalid or expired cookie gets here and is sent back to sign in.
  if (!user) redirect("/");

  return (
    <div className="page-column flex flex-col gap-6">
      <h1 className="sr-only">Build a new card</h1>
      <Link href="/dashboard" className="text-muted-foreground text-sm">
        ← Back to your cards
      </Link>
      <CardBuilder mode="create" onSave={saveCard} onSaveDraft={saveDraft.bind(null, null)} />
    </div>
  );
}
