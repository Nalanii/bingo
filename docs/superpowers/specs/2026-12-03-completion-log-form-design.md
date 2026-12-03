# Completion log form: date, photo and note in one step

## Why

Recording a completion with details takes too many steps today. Tapping a
square logs it for today with nothing attached. To add a photo you then open the
history modal, where photos save straight away but dates and notes wait for a
Save button, so that button usually does nothing. Catching up on past days is
the worst case: logging 4 earlier puzzles on a 20-puzzle counter means tapping
**+** four times (each stamps today), then opening the history and fixing four
dates and adding four photos one entry at a time. Each past puzzle has its own
date, photo and note.

## Goals

- Tapping **+** on a counter square, or tapping an incomplete check square,
  opens a small **log form**:
  - **Date**: defaults to today; can't be in the future.
  - **Photo**: optional, with a thumbnail preview once picked.
  - **Note**: optional, same length limit as today.
  - **Add**: one tap logs the completion with everything attached.
- Logging for today with no extras costs two taps (open, Add).
- Catching up on N past completions is N rounds of: open form, pick date,
  attach photo, Add. No editing after the fact.
- The history modal is only for changing past entries, and every change saves
  as soon as it's made:
  - **Date** saves when a valid date is picked.
  - **Note** saves when the field loses focus, and after a short pause in
    typing.
  - **Photo** saves on pick or remove (unchanged).
  - Each row shows the same brief "Saved ✓" flash for any change.
  - The Save button and the "discard unsaved changes?" prompt go away.

## Non-goals

- Bulk entry (several completions in one form), or creating entries from
  several photos at once using their capture dates. Possible later.
- Changes to the export image, the dashboard, or how progress and bingo lines
  are worked out.

## Anti-goals

- Logging today must not take more than two taps.
- Nothing typed may be lost without warning: a note that fails to save shows
  an error on its row and keeps the typed text.
- A failed photo upload must not leave a half-made completion behind.

## Approaches

1. **Form on every tap (chosen).** + and check-square taps open the log form.
   This solves both "add the photo when I log it" and "backdating". It costs one
   extra tap for a plain "done today".
2. **"Add a past one" form inside the history modal.** Keeps one-tap logging for
   today, but adding a photo to today's entry still means a second trip into the
   history. Not chosen.
3. **Pick several photos, one entry each, dated by capture time.** Fastest when
   every entry has a photo, but phones don't reliably pass the capture date
   through the browser. Left for later (see Non-goals).

## Decided

- The log form is used for both check squares and counter squares.
- History edits save automatically; the Save button is removed.

## Builder's calls (proposed, can be changed)

- **Tapping a completed check square** opens its history modal (date, note,
  photo) instead of the undo prompt. The modal gets an **Undo completion**
  button, which keeps the existing "this permanently deletes its history"
  confirmation.
- **Counter −** keeps its current one-tap "remove the latest entry"
  behaviour.
- **The form's date resets to today each time it opens**, rather than
  remembering the last date picked.
- **One server action creates the completion**, taking date, note and photo
  together (`FormData`). It enforces the same rules as today: it rejects a
  future date, a counter already at its goal, a check square that's already
  complete, and a photo that's too large or the wrong type. It creates the
  Firestore doc, then uploads the photo. If the upload fails it deletes the
  doc and returns an error, so the form stays open with the user's input
  intact. The existing request body limit in `next.config.ts` already allows
  for the photo.
- **The square updates once the server confirms**, not optimistically, with a
  spinner on Add. The bingo/blackout celebrations fire exactly as they do now.
- **The log form uses the same dialog style** as the history modal (centered,
  same animations, `useDialogA11y`). Escape or tapping the backdrop closes it
  without logging. If a photo or note has been entered, it asks before
  discarding them.
- **The history button** stays on squares that have entries, so it remains the
  way to edit past entries on counter squares.
- The old no-details paths (`toggleSquareCompletion`'s create branch and
  `incrementSquareProgress`) are replaced by the new action and removed where
  nothing else uses them.

## Left to the builder

Component split, debounce timing, exact copy, and test coverage, all following
the existing patterns in `completion-history-modal.tsx` and its tests.
