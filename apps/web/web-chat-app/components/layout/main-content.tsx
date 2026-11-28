import { ReactNode } from "react";

export function MainContent({
  children,
  className = "",
  variant = "default",
}: {
  children: ReactNode;
  className?: string;
  variant?: "default" | "chat";
}) {
  return (
    <section
      className={`flex min-h-0 min-w-0 flex-1 flex-col ${
        variant === "chat" ? "chat-panel-wallpaper" : "bg-aurora-background"
      } ${className}`}
    >
      {children}
    </section>
  );
}
