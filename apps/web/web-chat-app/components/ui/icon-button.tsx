"use client";

import { ButtonHTMLAttributes, ReactNode } from "react";
import { Tooltip } from "./tooltip";

export const iconSize = "size-5 shrink-0 pointer-events-none";

type IconButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  label: string;
  children: ReactNode;
  tooltip?: boolean;
};

export function IconButton({
  label,
  children,
  className = "",
  type = "button",
  tooltip = true,
  ...props
}: IconButtonProps) {
  const expanded = props["aria-expanded"];
  const hideTooltip = !tooltip || expanded === true || expanded === "true";
  const button = (
    <button
      type={type}
      aria-label={label}
      className={`inline-flex items-center justify-center rounded-lg p-2 hover:bg-aurora-surface-alt disabled:cursor-not-allowed disabled:opacity-50 ${className}`}
      {...props}
    >
      {children}
    </button>
  );
  if (hideTooltip) return button;
  return <Tooltip label={label}>{button}</Tooltip>;
}
