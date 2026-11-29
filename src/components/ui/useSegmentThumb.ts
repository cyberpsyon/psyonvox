import { useLayoutEffect, useState, type RefObject } from "react";

// Positions a segmented control's sliding thumb under the active option
// (CSS variables, no layout library). Port of the CertRx hook.
export function useSegmentThumb(ref: RefObject<HTMLElement | null>, activeKey: unknown): boolean {
  const [live, setLive] = useState(false);
  useLayoutEffect(() => {
    const box = ref.current;
    if (!box) return undefined;
    const place = () => {
      const on = box.querySelector<HTMLElement>("[data-seg-on='true']");
      if (!on) return;
      box.style.setProperty("--t-x", `${on.offsetLeft}px`);
      box.style.setProperty("--t-y", `${on.offsetTop}px`);
      box.style.setProperty("--t-w", `${on.offsetWidth}px`);
      box.style.setProperty("--t-h", `${on.offsetHeight}px`);
      setLive(true);
    };
    place();
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(place) : null;
    ro?.observe(box);
    void document.fonts?.ready?.then(place);
    return () => ro?.disconnect();
  }, [ref, activeKey]);
  return live;
}
