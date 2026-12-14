import Link from "next/link";
import { redirect } from "next/navigation";
import { getUser } from "@/lib/auth";
import { CardBuilder } from "../_builder/card-builder";
import { saveCard } from "./actions";

export default async function NewCardPage() {
  const user = await getUser();
  // The proxy only gates /dashboard paths by cookie validity, so this keeps the
  // page safe if it's reached another way. Redirect defensively instead of
  // silently rendering an empty state.
  if (!user) redirect("/");

  return (
    <div className="page-column flex flex-col gap-6">
      <h1 className="sr-only">Build a new card</h1>
      <Link href="/dashboard" className="text-muted-foreground text-sm">
        ← Back to your cards
      </Link>
      <CardBuilder mode="create" onSave={saveCard} />
    </div>
  );
}
