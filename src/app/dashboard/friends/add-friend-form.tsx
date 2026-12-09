"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  friendInvitePath,
  maskedFriendCodeCaret,
  maskFriendCodeInput,
  normalizeFriendCode,
} from "@/lib/friends/code";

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
          placeholder="ABCD-2345"
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? "friend-code-error" : undefined}
          className="font-mono tracking-widest uppercase"
          onChange={(event) => {
            // Mask typed and pasted input to the displayed `ABCD-2345` form.
            // Writing the masked value straight to the input (React leaves it
            // alone once it matches state) lets the caret stay where the user
            // was editing instead of jumping to the end.
            const input = event.target;
            const raw = input.value;
            const masked = maskFriendCodeInput(raw);
            const caret = maskedFriendCodeCaret(raw, input.selectionStart ?? raw.length);
            if (masked !== raw) {
              input.value = masked;
              input.setSelectionRange(caret, caret);
            }
            setValue(masked);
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
