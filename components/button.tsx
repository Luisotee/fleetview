import type { ButtonHTMLAttributes, ReactNode } from "react";

import { Icon } from "@/components/icon";
import { cn } from "@/lib/utils";

type Variant = "primary" | "secondary" | "ghost" | "danger";
type Size = "md" | "sm" | "xs";

const VARIANT: Record<Variant, string> = {
  primary: "btn-primary",
  secondary: "btn-secondary",
  ghost: "btn-ghost",
  danger: "btn-danger",
};
const SIZE: Record<Size, string> = { md: "", sm: "btn-sm", xs: "btn-xs" };

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: Variant;
  size?: Size;
  icon?: string;
  iconRight?: string;
  children?: ReactNode;
};

export function Button({
  variant = "secondary",
  size = "md",
  icon,
  iconRight,
  children,
  className = "",
  disabled,
  type = "button",
  ...rest
}: ButtonProps) {
  const iconSize = size === "xs" ? 13 : 14;
  return (
    <button
      type={type}
      disabled={disabled}
      className={cn("btn", VARIANT[variant], SIZE[size], disabled && "opacity-40 cursor-not-allowed", className)}
      {...rest}
    >
      {icon && <Icon name={icon} size={iconSize} />}
      {children}
      {iconRight && <Icon name={iconRight} size={iconSize} />}
    </button>
  );
}

type IconButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  icon: string;
  title: string;
  active?: boolean;
  size?: number;
};

export function IconButton({ icon, title, active = false, size = 32, className = "", ...rest }: IconButtonProps) {
  return (
    <button
      title={title}
      aria-label={title}
      className={cn(
        "inline-flex items-center justify-center rounded-md transition-colors border",
        active
          ? "border-[rgba(91,140,255,0.30)] bg-[rgba(91,140,255,0.12)] text-[#a8c0ff]"
          : "border-transparent text-[var(--fg-1)] hover:bg-[rgba(255,255,255,0.04)] hover:text-[var(--fg-0)]",
        className,
      )}
      style={{ width: size, height: size }}
      {...rest}
    >
      <Icon name={icon} size={16} />
    </button>
  );
}
