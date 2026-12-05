import * as React from "react";
import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";

import { cn } from "@/lib/utils";

const buttonVariants = cva(
  // `press` and `hover-glass` carry the whole interaction system: a 1.5% press
  // that also dims, and a 0.4% lift that also brightens, both gated so a phone
  // never gets a stuck hover state.
  "press inline-flex cursor-pointer items-center justify-center gap-2 whitespace-nowrap rounded-md text-sm font-medium focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50 disabled:cursor-not-allowed [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        default: "bg-[var(--brand-primary)] text-primary-foreground hover:bg-[var(--brand-accent)]",
        destructive: "bg-destructive text-destructive-foreground shadow-sm hover:bg-destructive/90",
        // Outline and secondary are the everyday glass controls: level 2, so
        // they sit quietly inside the level 1 surfaces they appear on.
        // Every button is one solid card fill with one hairline. Variants
        // differ by weight of text and border, never by a second layer.
        outline:
          "border border-[var(--brand-line)] bg-[var(--brand-raised)] text-foreground hover:bg-[var(--brand-surface)]",
        secondary:
          "border border-[var(--brand-line)] bg-[var(--brand-raised)] text-foreground hover:bg-[var(--brand-surface)]",
        ghost:
          "border border-transparent bg-[var(--brand-raised)] text-foreground hover:bg-[var(--brand-surface)]",
        link: "text-primary underline-offset-4 hover:underline",
      },
      size: {
        default: "h-9 px-4 py-2",
        sm: "h-8 rounded-md px-3 text-xs",
        lg: "h-10 rounded-md px-8",
        icon: "h-9 w-9",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  },
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>, VariantProps<typeof buttonVariants> {
  asChild?: boolean;
}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, ...props }, ref) => {
    const Comp = asChild ? Slot : "button";
    return (
      <Comp className={cn(buttonVariants({ variant, size, className }))} ref={ref} {...props} />
    );
  },
);
Button.displayName = "Button";

export { Button, buttonVariants };
