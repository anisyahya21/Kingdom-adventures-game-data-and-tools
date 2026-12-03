import { type ComponentPropsWithoutRef, useLayoutEffect, useRef, useState } from "react";

type StickyTableRegionProps = ComponentPropsWithoutRef<"div">;

export function StickyTableRegion({ className = "", children, tabIndex, ...props }: StickyTableRegionProps) {
  const regionRef = useRef<HTMLDivElement>(null);
  const [overflowing, setOverflowing] = useState(false);

  useLayoutEffect(() => {
    const region = regionRef.current;
    const table = region?.querySelector(":scope > table");
    if (!region || !table) return;

    function measure() {
      if (!region || !table) return;
      const bounds = region.getBoundingClientRect();
      const { borderLeftWidth, borderRightWidth } = getComputedStyle(region);
      // Measure against the full inner width so a vertical scrollbar cannot
      // keep the region in scrolling mode after the table fits again.
      const availableWidth = bounds.width - parseFloat(borderLeftWidth) - parseFloat(borderRightWidth);
      setOverflowing(table.getBoundingClientRect().width - availableWidth > 0.5);
    }

    measure();
    const resize = new ResizeObserver(measure);
    resize.observe(region, { box: "border-box" });
    resize.observe(table, { box: "border-box" });
    return () => resize.disconnect();
  }, []);

  return (
    <div
      {...props}
      ref={regionRef}
      className={`ka-sticky-table-region ${className}`}
      data-horizontal-overflow={overflowing ? "" : undefined}
      tabIndex={tabIndex ?? (overflowing ? 0 : undefined)}
    >
      {children}
    </div>
  );
}
