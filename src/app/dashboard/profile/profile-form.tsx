"use client";

import { useEffect, useId, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Camera, ImagePlus, Trash2 } from "lucide-react";
import { ALLOWED_PHOTO_TYPES, ALLOWED_PHOTO_TYPES_LABEL } from "@/lib/completion-photos";
import { photoTypeError, preparePhotoForUpload } from "@/lib/prepare-photo";
import { MAX_DISPLAY_NAME_LENGTH } from "@/lib/profile";
import { useUnsavedChanges } from "@/lib/use-unsaved-changes";
import { cn } from "@/lib/utils";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { FriendAvatar, friendName } from "@/components/friend-avatar";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { removeProfilePhoto, updateDisplayName, uploadProfilePhoto } from "./actions";

const GENERIC_ERROR = "Something went wrong. Try again.";
const PHOTO_ACCEPT = Object.keys(ALLOWED_PHOTO_TYPES).join(",");

type Status = { kind: "success" | "error"; message: string } | null;
type PhotoBusy = "preparing" | "uploading" | "removing" | null;

/** Success text goes in a polite live region; errors interrupt as alerts. */
function StatusMessage({ status, className }: { status: Status; className?: string }) {
  return (
    <>
      <p
        role="status"
        className={cn("text-success-on-surface text-sm font-semibold empty:hidden", className)}
      >
        {status?.kind === "success" ? status.message : ""}
      </p>
      {status?.kind === "error" ? (
        <p role="alert" className={cn("text-destructive text-sm", className)}>
          {status.message}
        </p>
      ) : null}
    </>
  );
}

/**
 * A look-alike of the row a friend sees in their crew list, fed the unsaved
 * name and current photo so the user can try a name on before saving it.
 */
function FriendViewPreview({
  displayName,
  avatarUrl,
}: {
  displayName: string;
  avatarUrl: string | null;
}) {
  const titleId = useId();
  return (
    <Card role="region" aria-labelledby={titleId}>
      <CardHeader>
        <CardTitle id={titleId}>
          How friends see you <span aria-hidden="true">👀</span>
        </CardTitle>
      </CardHeader>
      <CardContent>
        <div className="border-border bg-muted/40 flex items-center gap-3 rounded-[var(--radius-lg)] border-2 px-4 py-3">
          <FriendAvatar displayName={displayName} avatarUrl={avatarUrl} />
          <p className="min-w-0 flex-1 truncate font-semibold">{friendName({ displayName })}</p>
          {/* Stands in for the friend's "Cards" button: flat and muted so it doesn't read as clickable. */}
          <span
            aria-hidden="true"
            className="bg-muted text-muted-foreground shrink-0 rounded-full px-3 py-1 text-xs font-semibold select-none"
          >
            Cards
          </span>
        </div>
      </CardContent>
    </Card>
  );
}

/** Start announcing the remaining name length once this few characters are left. */
const NAME_ANNOUNCE_REMAINING_AT = 10;

/**
 * Screen-reader-only countdown for the display name. The visual `n/40`
 * counter is aria-hidden and `maxLength` truncates silently, so this polite
 * live region speaks the remaining count, but only near the limit so it
 * isn't chatty on every keystroke.
 */
function NameLengthAnnouncer({ length }: { length: number }) {
  const remaining = MAX_DISPLAY_NAME_LENGTH - length;
  const message =
    remaining <= 0
      ? "Character limit reached."
      : remaining <= NAME_ANNOUNCE_REMAINING_AT
        ? `${remaining} ${remaining === 1 ? "character" : "characters"} left.`
        : "";
  return (
    <span aria-live="polite" aria-atomic="true" className="sr-only">
      {message}
    </span>
  );
}

/**
 * Edits the signed-in user's display name and profile picture — what friends
 * see next to their cards. Each change saves through a Server Action, then
 * refreshes the route so the header avatar picks it up.
 */
export function ProfileForm({
  initialDisplayName,
  initialAvatarUrl,
}: {
  initialDisplayName: string | null;
  initialAvatarUrl: string | null;
}) {
  const router = useRouter();
  const nameId = useId();
  const nameHelpId = useId();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const uploadButtonRef = useRef<HTMLButtonElement>(null);
  const removeButtonRef = useRef<HTMLButtonElement>(null);
  // Set when a removal succeeds: the focused "Remove photo" button is about to
  // unmount, so focus moves to the upload button once the removal settles.
  const focusUploadRef = useRef(false);
  const nameInputRef = useRef<HTMLInputElement>(null);
  // Set when "Clear name" succeeds: that button unmounts with the saved name,
  // so focus moves to the name input instead of falling back to the page.
  const focusNameRef = useRef(false);

  const [savedName, setSavedName] = useState(initialDisplayName);
  const [nameValue, setNameValue] = useState(initialDisplayName ?? "");
  const [savingName, setSavingName] = useState(false);
  const [nameStatus, setNameStatus] = useState<Status>(null);

  const [avatarUrl, setAvatarUrl] = useState(initialAvatarUrl);
  const [photoBusy, setPhotoBusy] = useState<PhotoBusy>(null);
  const [photoStatus, setPhotoStatus] = useState<Status>(null);
  const [confirmRemove, setConfirmRemove] = useState(false);

  useEffect(() => {
    if (photoBusy !== null || !focusUploadRef.current) return;
    focusUploadRef.current = false;
    uploadButtonRef.current?.focus();
    // avatarUrl is a dependency too: a fast removal can land in the same
    // render as the busy state it started, leaving photoBusy unchanged.
  }, [photoBusy, avatarUrl]);

  useEffect(() => {
    if (savingName || !focusNameRef.current) return;
    focusNameRef.current = false;
    nameInputRef.current?.focus();
  }, [savingName, savedName]);

  const nameUnchanged = nameValue.trim() === (savedName ?? "");
  useUnsavedChanges(!nameUnchanged);

  async function saveName(raw: string, { focusNameOnSuccess = false } = {}) {
    setSavingName(true);
    setNameStatus(null);
    try {
      const result = await updateDisplayName(raw);
      if (!result.ok) {
        setNameStatus({ kind: "error", message: result.error });
        return;
      }
      setSavedName(result.displayName);
      setNameValue(result.displayName ?? "");
      if (focusNameOnSuccess) focusNameRef.current = true;
      setNameStatus({
        kind: "success",
        message: result.displayName
          ? `Saved! Friends now see you as ${result.displayName}.`
          : "Name cleared — you're a Mystery player now.",
      });
      router.refresh();
    } catch (error) {
      console.error("saveName: failed to save display name", error);
      setNameStatus({ kind: "error", message: GENERIC_ERROR });
    } finally {
      setSavingName(false);
    }
  }

  function handleNameSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (savingName || nameUnchanged) return;
    void saveName(nameValue);
  }

  async function handlePhotoFileChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;

    const typeError = photoTypeError(file);
    if (typeError) {
      setPhotoStatus({ kind: "error", message: typeError });
      return;
    }

    setPhotoStatus(null);
    setPhotoBusy("preparing");
    try {
      const prepared = await preparePhotoForUpload(file);
      if (!prepared.ok) {
        setPhotoStatus({ kind: "error", message: prepared.error });
        return;
      }

      setPhotoBusy("uploading");
      const formData = new FormData();
      formData.append("photo", prepared.file);
      const result = await uploadProfilePhoto(formData);
      if (!result.ok) {
        setPhotoStatus({ kind: "error", message: result.error });
        return;
      }

      setAvatarUrl(result.avatarUrl);
      setPhotoStatus({ kind: "success", message: "Looking good! Your new photo is saved." });
      router.refresh();
    } catch (error) {
      console.error("handlePhotoFileChange: failed to upload profile photo", error);
      setPhotoStatus({ kind: "error", message: GENERIC_ERROR });
    } finally {
      setPhotoBusy(null);
    }
  }

  async function handleRemovePhoto() {
    setConfirmRemove(false);
    setPhotoStatus(null);
    setPhotoBusy("removing");
    try {
      const result = await removeProfilePhoto();
      if (!result.ok) {
        setPhotoStatus({ kind: "error", message: result.error });
        // The confirm dialog has closed; put focus back on the button that opened it.
        removeButtonRef.current?.focus();
        return;
      }
      setAvatarUrl(null);
      focusUploadRef.current = true;
      setPhotoStatus({ kind: "success", message: "Photo removed — your initial is back on duty." });
      router.refresh();
    } catch (error) {
      console.error("handleRemovePhoto: failed to remove profile photo", error);
      setPhotoStatus({ kind: "error", message: GENERIC_ERROR });
      removeButtonRef.current?.focus();
    } finally {
      setPhotoBusy(null);
    }
  }

  const uploading = photoBusy === "preparing" || photoBusy === "uploading";

  return (
    // From md up: a narrow picture card on the left, spanning the name card and the
    // friend-view preview stacked on the right; any spare height goes to the name card.
    <div className="grid gap-6 md:grid-cols-[15rem_minmax(0,1fr)] md:grid-rows-[1fr_auto]">
      <Card className="md:row-span-2">
        <CardHeader>
          <CardTitle>
            Your picture <span aria-hidden="true">📸</span>
          </CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          {/* A centered stack at every width: photo, then buttons, then the file-type hint. */}
          <div className="flex flex-col items-center gap-4">
            <FriendAvatar
              displayName={savedName}
              avatarUrl={avatarUrl}
              className="size-32 text-4xl sm:size-36 sm:text-5xl"
            />
            <div className="flex w-full flex-col items-center gap-3">
              {/* Side by side on sm; stacked again from md, where the card is too narrow for a row. */}
              <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:flex-wrap sm:justify-center md:w-full md:flex-col">
                <Button
                  ref={uploadButtonRef}
                  type="button"
                  variant="secondary"
                  className="w-full sm:w-auto md:w-full"
                  loading={uploading}
                  disabled={photoBusy !== null}
                  // Stay focusable while busy so keyboard focus survives the upload.
                  focusableWhenDisabled
                  onClick={() => fileInputRef.current?.click()}
                >
                  {uploading ? null : avatarUrl ? (
                    <ImagePlus aria-hidden="true" className="size-4" />
                  ) : (
                    <Camera aria-hidden="true" className="size-4" />
                  )}
                  {photoBusy === "preparing"
                    ? "Shrinking photo…"
                    : photoBusy === "uploading"
                      ? "Uploading…"
                      : avatarUrl
                        ? "Change photo"
                        : "Upload photo"}
                </Button>
                {avatarUrl ? (
                  <Button
                    ref={removeButtonRef}
                    type="button"
                    variant="outline"
                    className="text-destructive w-full sm:w-auto md:w-full"
                    loading={photoBusy === "removing"}
                    disabled={photoBusy !== null}
                    focusableWhenDisabled
                    onClick={() => setConfirmRemove(true)}
                  >
                    {photoBusy === "removing" ? null : (
                      <Trash2 aria-hidden="true" className="size-4" />
                    )}
                    {photoBusy === "removing" ? "Removing…" : "Remove photo"}
                  </Button>
                ) : null}
              </div>
              <p className="text-muted-foreground text-center text-sm">
                {ALLOWED_PHOTO_TYPES_LABEL}. Big photos get shrunk to fit.
              </p>
            </div>
          </div>
          <StatusMessage status={photoStatus} className="text-center" />
          <input
            ref={fileInputRef}
            type="file"
            tabIndex={-1}
            aria-hidden="true"
            accept={PHOTO_ACCEPT}
            className="hidden"
            onChange={handlePhotoFileChange}
          />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>
            Your name <span aria-hidden="true">🏷️</span>
          </CardTitle>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleNameSubmit} className="flex flex-col gap-3" noValidate>
            <div className="flex flex-col gap-2">
              {/* The card title already reads "Your name"; this label only names the input for screen readers. */}
              <label htmlFor={nameId} className="sr-only">
                Display name
              </label>
              <Input
                ref={nameInputRef}
                id={nameId}
                value={nameValue}
                maxLength={MAX_DISPLAY_NAME_LENGTH}
                autoComplete="nickname"
                placeholder={friendName({ displayName: null })}
                aria-describedby={nameHelpId}
                // readOnly rather than disabled, so a focused input keeps focus while saving.
                readOnly={savingName}
                className="read-only:opacity-70"
                onChange={(event) => {
                  setNameValue(event.target.value);
                  if (nameStatus) setNameStatus(null);
                }}
              />
              <div className="flex items-baseline justify-between gap-3">
                <p id={nameHelpId} className="text-muted-foreground text-sm">
                  Up to {MAX_DISPLAY_NAME_LENGTH} characters. Leave it blank and friends see you as
                  &ldquo;Mystery player&rdquo;.
                </p>
                <span
                  className="text-muted-foreground shrink-0 text-xs tabular-nums"
                  aria-hidden="true"
                >
                  {nameValue.length}/{MAX_DISPLAY_NAME_LENGTH}
                </span>
                <NameLengthAnnouncer length={nameValue.length} />
              </div>
            </div>
            <div className="flex flex-col gap-2 sm:flex-row sm:justify-end">
              <Button
                type="submit"
                className="w-full sm:w-auto"
                loading={savingName}
                disabled={nameUnchanged}
                // A successful save makes the name "unchanged"; keep focus on this button.
                focusableWhenDisabled
              >
                {savingName ? "Saving…" : "Save name"}
              </Button>
              {savedName !== null ? (
                <Button
                  type="button"
                  variant="ghost"
                  className="w-full sm:w-auto"
                  disabled={savingName}
                  focusableWhenDisabled
                  onClick={() => void saveName("", { focusNameOnSuccess: true })}
                >
                  Clear name
                </Button>
              ) : null}
            </div>
            <StatusMessage status={nameStatus} />
          </form>
        </CardContent>
      </Card>

      <FriendViewPreview displayName={nameValue} avatarUrl={avatarUrl} />

      {confirmRemove ? (
        <ConfirmDialog
          ariaLabel="Remove your photo?"
          message="Remove your photo? Friends will see your initial instead."
          confirmLabel="Remove"
          cancelLabel="Keep it"
          onCancel={() => setConfirmRemove(false)}
          onConfirm={() => void handleRemovePhoto()}
        />
      ) : null}
    </div>
  );
}
