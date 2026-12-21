import { useCallback, useEffect, useRef } from "react";
import { Button, type ButtonProps } from "@/components/ui/button";

interface ProgressiveListMoreProps extends Omit<ButtonProps, "onClick"> {
  visibleCount: number;
  totalCount: number;
  onMore: () => void;
}

/** Reveal the next batch before it reaches the viewport; keep a keyboard-accessible fallback. */
export function ProgressiveListMore({
  visibleCount,
  totalCount,
  onMore,
  children,
  ...buttonProps
}: ProgressiveListMoreProps) {
  const buttonRef = useRef<HTMLButtonElement>(null);
  const requestedAt = useRef<number | null>(null);

  const requestMore = useCallback(() => {
    if (visibleCount >= totalCount || requestedAt.current === visibleCount) return;
    requestedAt.current = visibleCount;
    onMore();
  }, [visibleCount, totalCount, onMore]);

  useEffect(() => {
    if (requestedAt.current !== visibleCount) requestedAt.current = null;
    const button = buttonRef.current;
    if (!button || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) {
        observer.disconnect();
        requestMore();
      }
    }, { rootMargin: "0px 0px 500px 0px" });
    observer.observe(button);
    return () => observer.disconnect();
  }, [visibleCount, totalCount, requestMore]);

  if (visibleCount >= totalCount) return null;
  return <Button {...buttonProps} type="button" ref={buttonRef} onClick={requestMore}>{children}</Button>;
}
