import ReactMarkdown, { type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { cn } from './cn';

// Kept apart from Display.tsx so react-markdown and the remark/micromark stack
// ship only in the chunks of pages that render Markdown (notes, LaTeX preview),
// not in the entry bundle that every other page shares.

export function Markdown({
  children,
  className,
  components,
}: {
  children: string;
  className?: string;
  /** Override how elements render (e.g. images from local storage, link handling). */
  components?: Components;
}): React.ReactElement {
  return (
    <div
      className={cn(
        'text-body leading-relaxed text-fg',
        '[&_p]:my-2 [&_p:first-child]:mt-0 [&_p:last-child]:mb-0',
        '[&_ul]:my-2 [&_ul]:pl-5 [&_ul]:list-disc [&_ol]:my-2 [&_ol]:pl-5 [&_ol]:list-decimal [&_li]:my-0.5',
        '[&_strong]:font-semibold [&_strong]:text-fg-strong',
        '[&_h1]:text-title [&_h2]:text-title [&_h3]:text-body-lg [&_h1,&_h2,&_h3]:mt-3 [&_h1,&_h2,&_h3]:mb-1.5 [&_h1,&_h2,&_h3]:font-semibold [&_h1,&_h2,&_h3]:text-fg-strong',
        '[&_code]:rounded-xs [&_code]:bg-recessed [&_code]:px-1 [&_code]:font-mono [&_code]:text-caption',
        '[&_pre]:my-2 [&_pre]:overflow-x-auto [&_pre]:rounded-sm [&_pre]:bg-recessed [&_pre]:p-3 [&_pre_code]:bg-transparent [&_pre_code]:p-0',
        '[&_a]:text-accent-fg [&_a]:underline-offset-2 hover:[&_a]:underline',
        '[&_table]:my-2 [&_table]:w-full [&_table]:border-collapse [&_th]:border-b [&_th]:border-hairline [&_th]:py-1.5 [&_th]:text-left [&_th]:text-caption [&_th]:font-medium [&_th]:text-fg-muted [&_td]:border-b [&_td]:border-hairline [&_td]:py-1.5',
        '[&_blockquote]:my-2 [&_blockquote]:border-l-2 [&_blockquote]:border-line [&_blockquote]:pl-3 [&_blockquote]:text-fg-muted',
        className,
      )}
    >
      <ReactMarkdown remarkPlugins={[remarkGfm]} components={components}>
        {children}
      </ReactMarkdown>
    </div>
  );
}
