import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';

export function MarkdownPreview({ content }: { content: string }) {
  return (
    <div className="thin-scrollbar h-full overflow-y-auto bg-ink-900 px-8 py-6">
      <article className="mx-auto max-w-[780px] space-y-3 text-[12.5px] leading-relaxed text-mist [&_a]:text-accent [&_a]:underline [&_blockquote]:border-l-2 [&_blockquote]:border-accent/40 [&_blockquote]:pl-3 [&_blockquote]:text-mist-dim [&_code]:rounded [&_code]:bg-ink-800 [&_code]:px-1.5 [&_code]:py-0.5 [&_code]:font-mono [&_code]:text-[11px] [&_code]:text-accent-soft [&_h1]:border-b [&_h1]:border-line [&_h1]:pb-1.5 [&_h1]:text-[20px] [&_h1]:font-semibold [&_h1]:text-mist-bright [&_h2]:mt-5 [&_h2]:border-b [&_h2]:border-line/70 [&_h2]:pb-1 [&_h2]:text-[16px] [&_h2]:font-semibold [&_h2]:text-mist-bright [&_h3]:mt-4 [&_h3]:text-[13.5px] [&_h3]:font-semibold [&_h3]:text-mist-bright [&_li]:ml-5 [&_ol]:list-decimal [&_pre]:overflow-x-auto [&_pre]:rounded-lg [&_pre]:border [&_pre]:border-line [&_pre]:bg-ink-950 [&_pre]:p-3 [&_pre_code]:bg-transparent [&_pre_code]:p-0 [&_table]:w-full [&_table]:border-collapse [&_td]:border [&_td]:border-line [&_td]:px-2.5 [&_td]:py-1.5 [&_th]:border [&_th]:border-line [&_th]:bg-ink-850 [&_th]:px-2.5 [&_th]:py-1.5 [&_th]:text-left [&_ul]:list-disc">
        <ReactMarkdown remarkPlugins={[remarkGfm]}>{content}</ReactMarkdown>
      </article>
    </div>
  );
}
