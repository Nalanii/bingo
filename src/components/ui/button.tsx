import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";
import { Spinner } from "@/components/ui/spinner";

const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-full text-sm font-semibold transition-transform duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:pointer-events-none disabled:opacity-50 aria-disabled:pointer-events-none aria-disabled:opacity-50 active:scale-95",
  {
    variants: {
      variant: {
        primary:
          "bg-primary text-primary-foreground shadow-[0_4px_0_0_rgba(0,0,0,0.15)] hover:-translate-y-0.5",
        secondary:
          "bg-secondary text-secondary-foreground shadow-[0_4px_0_0_rgba(0,0,0,0.15)] hover:-translate-y-0.5",
        accent:
          "bg-accent text-accent-foreground shadow-[0_4px_0_0_rgba(0,0,0,0.15)] hover:-translate-y-0.5",
        outline:
          "border-2 border-control-border bg-card text-card-foreground hover:border-secondary",
        ghost: "hover:bg-muted text-foreground",
        destructive:
          "bg-destructive text-destructive-foreground shadow-[0_4px_0_0_rgba(0,0,0,0.15)] hover:-translate-y-0.5",
      },
      size: {
        sm: "h-9 px-4",
        md: "h-11 px-6",
        lg: "h-14 px-8 text-base",
        icon: "h-11 w-11",
      },
    },
    defaultVariants: {
      variant: "primary",
      size: "md",
    },
  },
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>, VariantProps<typeof buttonVariants> {
  /** Shows a spinner before `children` and disables the button while true. */
  loading?: boolean;
  /**
   * Mark the button unavailable (via `disabled` or `loading`) with
   * `aria-disabled` instead of the `disabled` attribute. A focused button then
   * keeps keyboard focus while it's unavailable, instead of dropping it to the
   * page. Clicks are ignored meanwhile, including the form submit a
   * `type="submit"` button would trigger.
   */
  focusableWhenDisabled?: boolean;
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  (
    {
      className,
      variant,
      size,
      loading,
      disabled,
      focusableWhenDisabled = false,
      onClick,
      children,
      ...props
    },
    ref,
  ) => {
    const unavailable = Boolean(disabled || loading);
    const softDisabled = focusableWhenDisabled && unavailable;
    return (
      <button
        ref={ref}
        className={cn(buttonVariants({ variant, size }), className)}
        disabled={focusableWhenDisabled ? undefined : unavailable}
        aria-disabled={softDisabled || undefined}
        onClick={softDisabled ? (event) => event.preventDefault() : onClick}
        {...props}
      >
        {loading ? <Spinner /> : null}
        {children}
      </button>
    );
  },
);
Button.displayName = "Button";

export { buttonVariants };
