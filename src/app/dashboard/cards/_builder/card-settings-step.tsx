"use client";

import * as React from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { Switch } from "@/components/ui/switch";
import { Tooltip } from "@/components/ui/tooltip";
import { isValidGridSize } from "@/lib/cards/grid";
import { HiddenCardNote, HideFromFriendsToggle } from "./hide-from-friends-toggle";
import { scrollToCenter, StepNav } from "./step-nav";
import { LABEL_MAX_LENGTH, type CardSettings, type SaveCardResult } from "./types";

const NAME_MAX_LENGTH = 128;

export type CardSettingsStepHandle = {
  /** Checks the settings as Next does: returns them trimmed, or null after showing the errors. */
  complete: () => CardSettings | null;
};

export function CardSettingsStep({
  mode = "create",
  defaultValues,
  onComplete,
  onSaveDraft,
  onValuesChange,
  ref,
}: {
  mode?: "create" | "edit";
  defaultValues: CardSettings;
  onComplete: (settings: CardSettings) => void;
  /** Provided in create mode only; shows a Save draft button. */
  onSaveDraft?: (settings: CardSettings) => Promise<SaveCardResult>;
  /** Told the settings as typed so far, on mount and after every change. */
  onValuesChange?: (settings: CardSettings) => void;
  /** Lets the builder finish this step from browser forward. */
  ref?: React.Ref<CardSettingsStepHandle>;
}) {
  const [isPending, startTransition] = React.useTransition();
  const [draftError, setDraftError] = React.useState<string | null>(null);
  const [name, setName] = React.useState(defaultValues.name);
  const [gridSize, setGridSize] = React.useState(defaultValues.gridSize);
  const [hasFreeSpace, setHasFreeSpace] = React.useState(defaultValues.hasFreeSpace);
  const [layout, setLayout] = React.useState(defaultValues.layout);
  const [visibleToFriends, setVisibleToFriends] = React.useState(defaultValues.visibleToFriends);
  const [customOn, setCustomOn] = React.useState(defaultValues.customFreeSpaceLabel !== null);
  const [customLabel, setCustomLabel] = React.useState(defaultValues.customFreeSpaceLabel ?? "");
  const [customHidden, setCustomHidden] = React.useState(
    defaultValues.customFreeSpaceHiddenFromFriends === true,
  );
  const [nameError, setNameError] = React.useState<string | null>(null);
  const [customError, setCustomError] = React.useState<string | null>(null);

  const locked = mode === "edit";
  const customActive = hasFreeSpace && customOn;

  const typed = React.useMemo<CardSettings>(
    () => ({
      name,
      gridSize,
      hasFreeSpace,
      layout,
      visibleToFriends,
      customFreeSpaceLabel: customActive ? customLabel : null,
      ...(customActive && customHidden && { customFreeSpaceHiddenFromFriends: true }),
    }),
    [
      name,
      gridSize,
      hasFreeSpace,
      layout,
      visibleToFriends,
      customActive,
      customLabel,
      customHidden,
    ],
  );

  const reportValues = React.useEffectEvent((values: CardSettings) => onValuesChange?.(values));
  React.useEffect(() => reportValues(typed), [typed]);

  const nameRef = React.useRef<HTMLInputElement>(null);
  const customLabelRef = React.useRef<HTMLInputElement>(null);

  const complete = (): CardSettings | null => {
    const trimmedName = name.trim();
    const trimmedLabel = customLabel.trim();
    const missingName = !trimmedName;
    const missingLabel = customActive && !trimmedLabel;
    if (missingName) setNameError("Give your card a name");
    if (missingLabel) setCustomError("Write your center square's goal");
    if (missingName || missingLabel) {
      const first = missingName ? nameRef.current : customLabelRef.current;
      first?.focus({ preventScroll: true });
      scrollToCenter(first);
      return null;
    }
    return {
      ...typed,
      name: trimmedName,
      customFreeSpaceLabel: customActive ? trimmedLabel : null,
    };
  };

  React.useImperativeHandle(ref, () => ({ complete }));

  const handleNext = () => {
    const next = complete();
    if (next) onComplete(next);
  };

  const handleSaveDraft = () => {
    if (!onSaveDraft) return;
    const trimmedName = name.trim();
    if (!trimmedName) {
      setNameError("Give your card a name");
      nameRef.current?.focus({ preventScroll: true });
      scrollToCenter(nameRef.current);
      return;
    }
    const trimmedLabel = customLabel.trim();
    setDraftError(null);
    startTransition(async () => {
      const result = await onSaveDraft({
        ...typed,
        name: trimmedName,
        customFreeSpaceLabel: customActive ? trimmedLabel : null,
      });
      if (result && !result.ok) setDraftError(result.error);
    });
  };

  // A draft save error lands near the bottom bar, so bring it into view even
  // when Save draft was clicked from the top one.
  const draftErrorRef = React.useRef<HTMLParagraphElement>(null);
  React.useEffect(() => {
    if (draftError) scrollToCenter(draftErrorRef.current);
  }, [draftError]);

  const renderNav = (position: "top" | "bottom") => (
    <StepNav step={1} position={position}>
      {onSaveDraft ? (
        <Button
          variant="outline"
          onClick={handleSaveDraft}
          loading={isPending}
          disabled={isPending}
        >
          {isPending ? "Saving…" : "Save draft"}
        </Button>
      ) : null}
      <Button onClick={handleNext} disabled={isPending}>
        Next
      </Button>
    </StepNav>
  );

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          {locked ? (
            <>
              Edit card <span aria-hidden="true">✏️</span>
            </>
          ) : (
            <>
              Build a new card <span aria-hidden="true">🎲</span>
            </>
          )}
        </CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-6">
        {renderNav("top")}
        <div className="flex flex-col gap-2">
          <label htmlFor="card-name" className="text-sm font-semibold">
            Card name
          </label>
          <Input
            id="card-name"
            ref={nameRef}
            value={name}
            maxLength={NAME_MAX_LENGTH}
            placeholder="Summer bucket list"
            onChange={(event) => {
              setName(event.target.value);
              if (nameError) setNameError(null);
            }}
          />
          {nameError ? (
            <p role="alert" className="text-destructive text-sm">
              {nameError}
            </p>
          ) : null}
        </div>

        <div className="flex flex-col gap-2">
          <span className="text-sm font-semibold">Grid size</span>
          <Tooltip
            label={locked ? "Grid size can't be changed after a card is created" : undefined}
          >
            <SegmentedControl
              aria-label="Grid size"
              value={String(gridSize)}
              onChange={(value) => {
                // Parses a UI string value into one of the known grid sizes.
                const parsed = Number(value);
                setGridSize(isValidGridSize(parsed) ? parsed : 5);
              }}
              disabled={locked}
              aria-describedby={locked ? "settings-locked-note" : undefined}
              options={[
                { value: "3", label: "3×3" },
                { value: "5", label: "5×5" },
              ]}
            />
          </Tooltip>
        </div>

        <div className="flex items-center justify-between gap-4">
          <label htmlFor="free-space" className="text-sm font-semibold">
            Free space in the center
          </label>
          <Tooltip
            label={locked ? "Free space can't be changed after a card is created" : undefined}
          >
            <Switch
              id="free-space"
              checked={hasFreeSpace}
              onChange={setHasFreeSpace}
              disabled={locked}
              aria-label="Free space in the center"
              aria-describedby={locked ? "settings-locked-note" : undefined}
            />
          </Tooltip>
        </div>

        {hasFreeSpace ? (
          <div className="border-border -mt-3 ml-2 flex flex-col gap-3 border-l-2 pl-4">
            <div className="flex items-center justify-between gap-4">
              <div className="flex flex-col gap-0.5">
                <label htmlFor="custom-free-space" className="text-sm font-semibold">
                  Custom free space
                </label>
                <p className="text-muted-foreground text-sm">Make the center your own big goal.</p>
              </div>
              <Tooltip
                label={
                  locked ? "Custom free space can't be changed after a card is created" : undefined
                }
              >
                <Switch
                  id="custom-free-space"
                  checked={customOn}
                  onChange={(next) => {
                    setCustomOn(next);
                    if (!next) setCustomError(null);
                  }}
                  disabled={locked}
                  aria-label="Custom free space"
                  aria-describedby={locked ? "settings-locked-note" : undefined}
                />
              </Tooltip>
            </div>
            {customOn ? (
              <div className="flex flex-col gap-2">
                <label htmlFor="custom-free-space-label" className="text-sm font-semibold">
                  Center square
                </label>
                <div className="flex items-center gap-2">
                  <Input
                    id="custom-free-space-label"
                    ref={customLabelRef}
                    value={customLabel}
                    maxLength={LABEL_MAX_LENGTH}
                    placeholder="Run a marathon"
                    className="min-w-0 flex-1"
                    onChange={(event) => {
                      setCustomLabel(event.target.value);
                      if (customError) setCustomError(null);
                    }}
                  />
                  <HideFromFriendsToggle
                    label="Hide center square from friends"
                    hidden={customHidden}
                    onChange={setCustomHidden}
                  />
                </div>
                {customError ? (
                  <p role="alert" className="text-destructive text-sm">
                    {customError}
                  </p>
                ) : null}
                {visibleToFriends ? null : (
                  <HiddenCardNote>hide button only matters once you share it.</HiddenCardNote>
                )}
              </div>
            ) : null}
          </div>
        ) : null}

        {locked ? (
          <p id="settings-locked-note" className="text-muted-foreground text-sm">
            Grid size, free space, and custom free space can&rsquo;t be changed after a card is
            created.
          </p>
        ) : null}

        <div className="flex flex-col gap-2">
          <span className="text-sm font-semibold">Square order</span>
          <SegmentedControl
            aria-label="Square order"
            value={layout}
            onChange={(value) => setLayout(value === "SET" ? "SET" : "RANDOM")}
            options={[
              { value: "RANDOM", label: "Random" },
              { value: "SET", label: "Set" },
            ]}
          />
        </div>

        <div className="flex items-center justify-between gap-4">
          <div className="flex flex-col gap-0.5">
            <label htmlFor="visible-to-friends" className="text-sm font-semibold">
              Visible to friends
            </label>
            <p id="visible-to-friends-note" className="text-muted-foreground text-sm">
              {visibleToFriends
                ? "Friends can peek at it, but only you can mark squares."
                : "Top secret — only you can see this card."}
            </p>
          </div>
          <Switch
            id="visible-to-friends"
            checked={visibleToFriends}
            onChange={setVisibleToFriends}
            aria-label="Visible to friends"
            aria-describedby="visible-to-friends-note"
          />
        </div>

        {draftError ? (
          <p ref={draftErrorRef} role="alert" className="text-destructive text-sm">
            {draftError}
          </p>
        ) : null}

        {renderNav("bottom")}
      </CardContent>
    </Card>
  );
}
