import type { ElementType } from "react";

// Kinetic headline: words rise out of a mask while the variable font
// stretches into its expanded width. Real spaces stay between words so
// screen readers and innerText read normal text.
export function Kinetic({
  as: Tag = "h2",
  text,
  highlight = "",
  className = "",
}: {
  as?: ElementType;
  text: string;
  highlight?: string;
  className?: string;
}) {
  const words = text.split(" ");
  return (
    <Tag className={`pv-kinetic ${className}`}>
      {words.map((w, i) => (
        <span key={i}>
          <span className={`kw${highlight && w.replace(/[^\w]/g, "") === highlight ? " hl" : ""}`}>
            <span style={{ ["--w" as string]: i }}>{w}</span>
          </span>
          {i < words.length - 1 ? " " : ""}
        </span>
      ))}
    </Tag>
  );
}
