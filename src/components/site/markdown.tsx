import Link from "next/link";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { cn } from "@/lib/utils";

/**
 * Renders editorial Markdown. Raw HTML is never rendered (react-markdown
 * escapes it by default). Internal links use next/link; external links open
 * in a new tab with rel="nofollow noopener noreferrer".
 */
export function Markdown({ children, className }: { children: string | null | undefined; className?: string }) {
  if (!children?.trim()) return null;
  return (
    <div className={cn("prose-content", className)}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          h1: ({ children }) => <h2>{children}</h2>,
          a: ({ href = "", children }) => {
            if (href.startsWith("/") && !href.startsWith("//")) return <Link href={href}>{children}</Link>;
            if (!/^https?:\/\//i.test(href)) return <>{children}</>;
            return (
              <a href={href} target="_blank" rel="nofollow noopener noreferrer">
                {children}
              </a>
            );
          },
          img: () => null,
        }}
      >
        {children}
      </ReactMarkdown>
    </div>
  );
}
