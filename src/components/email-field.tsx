import type { Ref } from "react";
import { Input } from "@/components/ui/input";

interface EmailFieldProps {
  /** Input id; the error paragraph gets `${id}-error` unless `errorId` is given. */
  id: string;
  errorId?: string;
  value: string;
  onChange: (value: string) => void;
  /** Inline validation message; also flags the input as invalid. */
  error?: string | null;
  inputRef?: Ref<HTMLInputElement>;
}

/** Labelled email input with an inline, accessibly wired error message. */
export function EmailField({
  id,
  errorId = `${id}-error`,
  value,
  onChange,
  error,
  inputRef,
}: EmailFieldProps) {
  return (
    <div className="flex flex-col gap-1.5 text-left">
      <div className="flex items-center gap-3">
        <label htmlFor={id} className="shrink-0 text-sm font-semibold">
          Email
        </label>
        <Input
          id={id}
          ref={inputRef}
          type="email"
          name="email"
          autoComplete="email"
          inputMode="email"
          required
          placeholder="you@example.com"
          value={value}
          onChange={(event) => onChange(event.target.value)}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errorId : undefined}
        />
      </div>
      {error ? (
        <p id={errorId} role="alert" className="text-destructive text-left text-sm">
          {error}
        </p>
      ) : null}
    </div>
  );
}
