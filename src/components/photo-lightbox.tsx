"use client";

import { useRef } from "react";
import { X } from "lucide-react";
import { useDialogA11y } from "@/lib/use-dialog-a11y";

interface PhotoLightboxProps {
  photoUrl: string;
  onClose: () => void;
}

/** Fullscreen overlay showing a single completion photo at full size. */
export function PhotoLightbox({ photoUrl, onClose }: PhotoLightboxProps) {
  const lightboxRef = useRef<HTMLDivElement>(null);
  useDialogA11y(lightboxRef, onClose);

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-black/80 p-4"
      onClick={(event) => {
        // Nested inside the history modal's overlay: don't let the click close it too.
        event.stopPropagation();
        onClose();
      }}
    >
      <div
        ref={lightboxRef}
        role="dialog"
        aria-modal="true"
        aria-label="Completion photo"
        tabIndex={-1}
        onClick={(event) => event.stopPropagation()}
      >
        {/* Capped to the viewport (less the overlay's p-4) rather than `max-h-full`:
            this wrapper has no set height, so a percentage cap wouldn't hold
            and a tall photo would overflow and scroll. `dvh` tracks mobile
            browser toolbars. */}
        {/* eslint-disable-next-line @next/next/no-img-element -- signed Firebase Storage URL, not a static asset next/image's optimizer would help with. */}
        <img
          src={photoUrl}
          alt="Completion photo"
          className="block max-h-[calc(100dvh-2rem)] max-w-[calc(100vw-2rem)] rounded-[var(--radius-sm)] object-contain"
        />
        <button
          type="button"
          aria-label="Close photo"
          className="border-control-border bg-card text-card-foreground focus-visible:ring-ring focus-visible:ring-offset-background absolute top-4 right-4 flex h-8 w-8 cursor-pointer items-center justify-center rounded-full border focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none"
          onClick={onClose}
        >
          <X className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
