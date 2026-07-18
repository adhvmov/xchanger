"use client";

import * as React from "react";

import { cn } from "@/lib/utils";

/**
 * Form primitives built on native elements.
 *
 * A native <select> gives us keyboard behaviour, screen-reader semantics and
 * the platform picker on mobile for free — all things a custom listbox has to
 * reimplement and usually gets subtly wrong.
 */

export const Select = React.forwardRef<
  HTMLSelectElement,
  React.SelectHTMLAttributes<HTMLSelectElement>
>(function Select({ className, ...props }, ref) {
  return (
    <select
      ref={ref}
      className={cn(
        "h-9 w-full rounded-md border border-input bg-background px-2 text-sm",
        "transition-colors hover:border-ring/50 disabled:opacity-50",
        className,
      )}
      {...props}
    />
  );
});

export const Input = React.forwardRef<
  HTMLInputElement,
  React.InputHTMLAttributes<HTMLInputElement>
>(function Input({ className, ...props }, ref) {
  return (
    <input
      ref={ref}
      className={cn(
        "h-9 w-full rounded-md border border-input bg-background px-3 text-sm",
        "placeholder:text-muted-foreground disabled:opacity-50",
        className,
      )}
      {...props}
    />
  );
});

interface SliderProps
  extends Omit<React.InputHTMLAttributes<HTMLInputElement>, "onChange"> {
  label: string;
  value: number;
  onValueChange: (value: number) => void;
  /** Rendered next to the label, e.g. "82%". */
  display?: string;
}

export function Slider({
  label,
  value,
  onValueChange,
  display,
  className,
  ...props
}: SliderProps) {
  return (
    <label className={cn("block space-y-1.5", className)}>
      <span className="flex items-center justify-between text-xs text-muted-foreground">
        <span>{label}</span>
        {display ? (
          <span className="font-mono tabular-nums text-foreground">
            {display}
          </span>
        ) : null}
      </span>
      <input
        type="range"
        value={value}
        onChange={(event) => onValueChange(Number(event.target.value))}
        className="h-1.5 w-full cursor-pointer appearance-none rounded-full bg-secondary accent-primary"
        {...props}
      />
    </label>
  );
}

export function Field({
  label,
  htmlFor,
  children,
  hint,
}: {
  label: string;
  htmlFor?: string;
  children: React.ReactNode;
  hint?: string;
}) {
  return (
    <div className="space-y-1.5">
      <label
        htmlFor={htmlFor}
        className="block text-xs font-medium text-muted-foreground"
      >
        {label}
      </label>
      {children}
      {hint ? <p className="text-[11px] text-muted-foreground">{hint}</p> : null}
    </div>
  );
}

export function Progress({
  value,
  className,
  indeterminate,
}: {
  value: number;
  className?: string;
  indeterminate?: boolean;
}) {
  const clamped = Math.max(0, Math.min(100, value));
  return (
    <div
      role="progressbar"
      aria-valuenow={indeterminate ? undefined : Math.round(clamped)}
      aria-valuemin={0}
      aria-valuemax={100}
      className={cn(
        "h-1.5 w-full overflow-hidden rounded-full bg-secondary",
        className,
      )}
    >
      <div
        className={cn(
          "h-full rounded-full bg-primary transition-[width] duration-300 ease-out",
          // Some engines cannot report progress; show motion rather than a
          // bar frozen at 0% that reads as "stuck".
          indeterminate && "w-1/3 animate-[pulse_1.4s_ease-in-out_infinite]",
        )}
        style={indeterminate ? undefined : { width: `${clamped}%` }}
      />
    </div>
  );
}
