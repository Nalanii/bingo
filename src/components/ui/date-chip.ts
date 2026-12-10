/**
 * Shared look of the small "Today" chip and round clear (×) button beside a
 * completion's date input: a purple-tinted pill in the app's secondary
 * color. The invisible `after:` layer extends the tap target to about 44px
 * tall without changing the layout.
 */
export const DATE_CHIP_CLASS =
  "border-secondary/50 bg-secondary/15 text-card-foreground hover:bg-secondary/25 hover:border-secondary focus-visible:ring-ring focus-visible:ring-offset-background relative cursor-pointer rounded-full border-2 px-2.5 py-1 text-xs font-semibold transition-colors select-none after:absolute after:-inset-x-1 after:-inset-y-2.5 after:content-[''] focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-40";

/** Extra classes that turn `DATE_CHIP_CLASS` into the round icon-only clear button. */
export const DATE_CLEAR_BUTTON_CLASS = "flex h-6 w-6 items-center justify-center p-0";
