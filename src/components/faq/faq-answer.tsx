import { Fragment } from "react";
import { findMatches, linkify, parseAnswer } from "@/lib/faq";
import { cn } from "@/lib/utils";

/**
 * Text med sökträffarna markerade. Bygger React-element av texten – ingen HTML
 * tolkas, så en fråga som innehåller "<script>" visas bara som de tecknen.
 */
export function Highlight({ text, terms }: { text: string; terms: string[] }) {
  const ranges = findMatches(text, terms);
  if (ranges.length === 0) return <>{text}</>;

  const parts: React.ReactNode[] = [];
  let last = 0;
  ranges.forEach(([start, end], i) => {
    if (start > last) parts.push(text.slice(last, start));
    parts.push(
      <mark
        key={i}
        className="rounded-[3px] bg-amber-200/70 px-0.5 text-inherit [box-decoration-break:clone]"
      >
        {text.slice(start, end)}
      </mark>,
    );
    last = end;
  });
  if (last < text.length) parts.push(text.slice(last));
  return <>{parts}</>;
}

/** En rad i svaret: text och länkar, med sökträffarna markerade. */
function Inline({ text, terms }: { text: string; terms: string[] }) {
  return (
    <>
      {linkify(text).map((part, i) =>
        part.type === "link" ? (
          <a
            key={i}
            href={part.href}
            className="link-inline break-words"
            {...(part.external ? { target: "_blank", rel: "noopener noreferrer" } : {})}
          >
            <Highlight text={part.text} terms={terms} />
          </a>
        ) : (
          <Highlight key={i} text={part.text} terms={terms} />
        ),
      )}
    </>
  );
}

/**
 * Svaret på en vanlig fråga: stycken, punktlistor och numrerade listor, med
 * webbadresser och e-postadresser som länkar. Se parseAnswer för reglerna.
 */
export function FaqAnswer({
  text,
  terms = [],
  className,
}: {
  text: string;
  /** Sökord att markera, vikta med foldText. */
  terms?: string[];
  className?: string;
}) {
  return (
    <div className={cn("space-y-3 leading-relaxed", className)}>
      {parseAnswer(text).map((block, i) => {
        if (block.type === "paragraph") {
          return (
            <p key={i}>
              {block.lines.map((line, j) => (
                <Fragment key={j}>
                  {j > 0 ? <br /> : null}
                  <Inline text={line} terms={terms} />
                </Fragment>
              ))}
            </p>
          );
        }
        const List = block.ordered ? "ol" : "ul";
        return (
          <List
            key={i}
            className={cn(
              "space-y-1.5 pl-5 marker:text-moss",
              block.ordered ? "list-decimal" : "list-disc",
            )}
          >
            {block.items.map((item, j) => (
              <li key={j} className="pl-1">
                <Inline text={item} terms={terms} />
              </li>
            ))}
          </List>
        );
      })}
    </div>
  );
}
