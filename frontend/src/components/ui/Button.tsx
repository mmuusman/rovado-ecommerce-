import { LoaderCircle } from "lucide-react";
import type { ButtonHTMLAttributes, ReactNode } from "react";
import { Link, type LinkProps } from "react-router-dom";

const VARIANTS = {
  primary: "bg-brand text-brand-on hover:bg-brand-strong",
  secondary: "border border-control bg-surface text-ink hover:border-ink hover:bg-sunken",
  ghost: "text-ink hover:bg-ink/10",
  danger: "border border-danger bg-surface text-danger hover:bg-danger-soft",
};
export type Variant = keyof typeof VARIANTS;
const SIZES = { md: "min-h-11 px-5", lg: "min-h-12 px-6 text-base" };
export const buttonClass = (variant: Variant = "primary", size: keyof typeof SIZES = "md", extra = "") =>
  `inline-flex items-center justify-center gap-2 rounded-control text-center text-sm font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-60 ${SIZES[size]} ${VARIANTS[variant]} ${extra}`;

interface Props extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: keyof typeof SIZES;
  busy?: boolean;
  children: ReactNode;
}
export function Button({
  variant,
  size,
  busy = false,
  className = "",
  children,
  disabled,
  type = "button",
  ...rest
}: Props) {
  return (
    <button
      type={type}
      disabled={disabled || busy}
      aria-busy={busy || undefined}
      className={buttonClass(variant, size, className)}
      {...rest}
    >
      {busy && <LoaderCircle aria-hidden className="size-4 animate-spin" />}
      {children}
    </button>
  );
}
export function ButtonLink({
  variant,
  size,
  className = "",
  ...rest
}: LinkProps & { variant?: Variant; size?: keyof typeof SIZES }) {
  return <Link className={buttonClass(variant, size, className)} {...rest} />;
}
interface IconProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  label: string;
  children: ReactNode;
}
export function IconButton({ label, className = "", children, type = "button", ...rest }: IconProps) {
  return (
    <button
      type={type}
      aria-label={label}
      title={label}
      className={`grid size-[44px] shrink-0 place-items-center rounded-full transition-colors hover:bg-ink/10 disabled:opacity-40 ${className}`}
      {...rest}
    >
      {children}
    </button>
  );
}
