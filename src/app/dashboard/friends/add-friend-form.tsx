"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { friendInvitePath, normalizeFriendCode } from "@/lib/friends/code";

/**
 * Takes a friend's code and sends the user to the same confirm page an
 * invite link opens, so typing a code and tapping a link land in one place.
 */
export function AddFriendForm() {
  const router = useRouter();
  const [value, setValue] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);
  const [isPending, startTransition] = React.useTransition();

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const code = normalizeFriendCode(value);
    if (!code) {
      setError("Friend codes are 8 letters and numbers, like ABCD-2345.");
      return;
    }
    setError(null);
    startTransition(() => router.push(friendInvitePath(code)));
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-2" noValidate>
      <label htmlFor="friend-code" className="text-sm font-semibold">
        Got a friend&rsquo;s code?
      </label>
      <div className="flex gap-2">
        <Input
          id="friend-code"
          value={value}
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          maxLength={16}
          placeholder="ABCD-2345"
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? "friend-code-error" : undefined}
          className="font-mono tracking-widest uppercase"
          onChange={(event) => {
            setValue(event.target.value);
            if (error) setError(null);
          }}
        />
        <Button type="submit" variant="secondary" loading={isPending} className="shrink-0">
          Find
        </Button>
      </div>
      {error ? (
        <p id="friend-code-error" role="alert" className="text-destructive text-sm">
          {error}
        </p>
      ) : null}
    </form>
  );
}
