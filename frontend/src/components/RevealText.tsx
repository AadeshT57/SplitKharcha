type Part = { text: string; className?: string };

/** Splits text into words that rise in one after another; restart it by changing the parent's key. */
export function RevealText({ parts }: { parts: Part[] }) {
  const words = parts.map((p) => p.text.split(' '));
  const offsets = words.map((_, i) => words.slice(0, i).reduce((n, w) => n + w.length, 0));
  return (
    <>
      {parts.map(({ className }, p) => (
        <span key={p} className={className}>
          {words[p]!.map((word, w) => (
            <span key={w}>
              <span className="reveal-word" style={{ '--i': offsets[p]! + w } as React.CSSProperties}>
                {word}
              </span>{' '}
            </span>
          ))}
        </span>
      ))}
    </>
  );
}
