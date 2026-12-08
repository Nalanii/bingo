"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button, buttonVariants } from "@/components/ui/button";
import { addFriend } from "../../actions";

/** The yes/not-now pair on the invite page; a yes lands on the new friend's cards. */
export function ConfirmAddFriend({ code }: { code: string }) {
  const router = useRouter();
  const [isPending, startTransition] = React.useTransition();
  const [error, setError] = React.useState<string | null>(null);

  function handleAdd() {
    setError(null);
    startTransition(async () => {
      const result = await addFriend(code);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      router.push(`/dashboard/friends/${result.friendUid}`);
    });
  }

  return (
    <div className="flex flex-col items-center gap-2">
      <div className="flex flex-wrap justify-center gap-2">
        <Button type="button" onClick={handleAdd} loading={isPending}>
          {isPending ? "Adding…" : "Add friend"}
        </Button>
        <Link href="/dashboard/friends" className={buttonVariants({ variant: "ghost" })}>
          Not now
        </Link>
      </div>
      {error ? (
        <p role="alert" className="text-destructive text-sm">
          {error}
        </p>
      ) : null}
    </div>
  );
}
