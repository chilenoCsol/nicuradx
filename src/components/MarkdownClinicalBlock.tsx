import React from 'react';

interface MarkdownClinicalBlockProps {
  content: string;
}

type BlockNode =
  | { type: 'heading'; level: number; text: string }
  | { type: 'paragraph'; text: string }
  | { type: 'ul'; items: string[] }
  | { type: 'ol'; items: string[] }
  | { type: 'table'; headers: string[]; rows: string[][] };

function isTableSeparatorLine(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed.includes('|')) return false;
  const cells = trimmed
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((c) => c.trim());
  return cells.length >= 2 && cells.every((c) => /^:?-{2,}:?$/.test(c));
}

function splitTableCells(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((c) => c.trim());
}

function parseMarkdownBlocks(markdown: string): BlockNode[] {
  const lines = markdown.replace(/\r\n/g, '\n').split('\n');
  const blocks: BlockNode[] = [];
  let i = 0;

  while (i < lines.length) {
    const raw = lines[i];
    const line = raw.trim();

    if (!line) {
      i += 1;
      continue;
    }

    if (line.includes('|') && i + 1 < lines.length && isTableSeparatorLine(lines[i + 1])) {
      const headers = splitTableCells(line);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && lines[i].trim().includes('|') && !isTableSeparatorLine(lines[i])) {
        const cells = splitTableCells(lines[i]);
        if (cells.some((c) => c.length > 0)) {
          rows.push(cells);
        }
        i += 1;
      }
      blocks.push({ type: 'table', headers, rows });
      continue;
    }

    const headingMatch = /^(#{1,4})\s+(.+)$/.exec(line);
    if (headingMatch) {
      blocks.push({
        type: 'heading',
        level: headingMatch[1].length,
        text: headingMatch[2].trim(),
      });
      i += 1;
      continue;
    }

    if (/^[-*•]\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^[-*•]\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^[-*•]\s+/, ''));
        i += 1;
      }
      blocks.push({ type: 'ul', items });
      continue;
    }

    if (/^\d+[.)]\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\d+[.)]\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^\d+[.)]\s+/, ''));
        i += 1;
      }
      blocks.push({ type: 'ol', items });
      continue;
    }

    const paraLines: string[] = [line];
    i += 1;
    while (
      i < lines.length &&
      lines[i].trim() !== '' &&
      !/^(#{1,4})\s+/.test(lines[i].trim()) &&
      !/^[-*•]\s+/.test(lines[i].trim()) &&
      !/^\d+[.)]\s+/.test(lines[i].trim()) &&
      !(
        lines[i].trim().includes('|') &&
        i + 1 < lines.length &&
        isTableSeparatorLine(lines[i + 1])
      )
    ) {
      paraLines.push(lines[i].trim());
      i += 1;
    }
    blocks.push({ type: 'paragraph', text: paraLines.join(' ') });
  }

  return blocks;
}

function renderInlineFormatting(text: string): React.ReactNode[] {
  const tokenRegex = /(\*\*[^*]+\*\*|`[^`]+`|\*[^*]+\*)/g;
  const parts = text.split(tokenRegex);

  return parts.map((part, idx) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      const inner = part.slice(2, -2);
      const upper = inner.toUpperCase();
      const toneClass =
        upper.includes('MALPOSICIONAD') ||
        upper.includes('CRÍTICO') ||
        upper.includes('CRITICO') ||
        upper.includes('ALERTA') ||
        upper.includes('MONOINTUBACIÓN')
          ? 'font-semibold text-rose-700 dark:text-rose-400'
          : upper.includes('SUBÓPTIM') ||
              upper.includes('SUBOPTIM') ||
              upper.includes('NO VISUALIZADO') ||
              upper.includes('VERIFICAR')
            ? 'font-semibold text-amber-800 dark:text-amber-300'
            : upper.includes('ÓPTIMA') || upper.includes('OPTIMA')
              ? 'font-semibold text-[#146C53] dark:text-[#4BC29A]'
              : 'font-semibold text-[#141E1B] dark:text-[#EDF3F1]';
      return (
        <strong key={idx} className={toneClass}>
          {inner}
        </strong>
      );
    }
    if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
      return (
        <code
          key={idx}
          className="px-1.5 py-0.5 rounded bg-[#EDF6F2] dark:bg-[#1B2A25] font-mono text-[11px] text-[#141E1B] dark:text-[#D9E6E1]"
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    if (part.startsWith('*') && part.endsWith('*') && part.length > 2) {
      return (
        <em key={idx} className="italic">
          {part.slice(1, -1)}
        </em>
      );
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

function getRowAlertTone(rowText: string): 'critical' | 'warning' | 'optimal' | 'normal' {
  const upper = rowText.toUpperCase();
  if (
    upper.includes('MALPOSICIONAD') ||
    upper.includes('CRÍTICO') ||
    upper.includes('CRITICO') ||
    upper.includes('MONOINTUBACIÓN') ||
    upper.includes('AURÍCULA DERECHA')
  ) {
    return 'critical';
  }
  if (
    upper.includes('SUBÓPTIM') ||
    upper.includes('SUBOPTIM') ||
    upper.includes('NO VISUALIZADO') ||
    upper.includes('ALERTA') ||
    upper.includes('PERIFÉRIC')
  ) {
    return 'warning';
  }
  if (upper.includes('ÓPTIMA') || upper.includes('OPTIMA')) {
    return 'optimal';
  }
  return 'normal';
}

export const MarkdownClinicalBlock: React.FC<MarkdownClinicalBlockProps> = ({ content }) => {
  const blocks = parseMarkdownBlocks(content || '');

  return (
    <div className="space-y-3 text-[13.5px] leading-relaxed text-[#2C3A35] dark:text-[#CBE0D8]">
      {blocks.map((block, bIdx) => {
        if (block.type === 'heading') {
          return (
            <h4
              key={bIdx}
              className="text-sm font-semibold text-[#141E1B] dark:text-[#EDF3F1] pt-2 first:pt-0"
            >
              {renderInlineFormatting(block.text)}
            </h4>
          );
        }

        if (block.type === 'paragraph') {
          return (
            <p key={bIdx} className="break-words">
              {renderInlineFormatting(block.text)}
            </p>
          );
        }

        if (block.type === 'ul') {
          return (
            <ul key={bIdx} className="list-disc pl-5 space-y-1.5">
              {block.items.map((item, iIdx) => (
                <li key={iIdx} className="break-words">
                  {renderInlineFormatting(item)}
                </li>
              ))}
            </ul>
          );
        }

        if (block.type === 'ol') {
          return (
            <ol key={bIdx} className="list-decimal pl-5 space-y-2">
              {block.items.map((item, iIdx) => (
                <li key={iIdx} className="break-words pl-0.5">
                  {renderInlineFormatting(item)}
                </li>
              ))}
            </ol>
          );
        }

        if (block.type === 'table') {
          return (
            <div key={bIdx} className="space-y-2.5">
              {/* Mobile Stacked Cards */}
              <div className="md:hidden space-y-2.5">
                {block.rows.map((row, rIdx) => {
                  const tone = getRowAlertTone(row.join(' '));
                  const cardTone =
                    tone === 'critical'
                      ? 'border-rose-300 dark:border-rose-900/70 bg-rose-50/70 dark:bg-rose-950/20'
                      : tone === 'warning'
                        ? 'border-amber-300 dark:border-amber-900/70 bg-amber-50/70 dark:bg-amber-950/20'
                        : 'border-[#DCE5E1] dark:border-[#263732] bg-[#FAFDFB] dark:bg-[#101816]';

                  return (
                    <div key={rIdx} className={`p-3.5 rounded-xl border space-y-2 ${cardTone}`}>
                      <div className="font-semibold text-[#141E1B] dark:text-[#EDF3F1] pb-1.5 border-b border-[#E5EEE9] dark:border-[#22312C] break-words">
                        {renderInlineFormatting(row[0] ?? '')}
                      </div>
                      {block.headers.slice(1).map((header, cIdx) => {
                        const cellVal = row[cIdx + 1] ?? '';
                        if (!cellVal) return null;
                        return (
                          <div key={cIdx} className="space-y-0.5">
                            <span className="text-[11px] font-medium text-[#5A6B64] dark:text-[#96ACA3] block">
                              {header}
                            </span>
                            <p className="text-xs text-[#23322D] dark:text-[#D9E6E1] break-words">
                              {renderInlineFormatting(cellVal)}
                            </p>
                          </div>
                        );
                      })}
                    </div>
                  );
                })}
              </div>

              {/* Desktop Table */}
              <div className="hidden md:block overflow-x-auto rounded-xl border border-[#DCE5E1] dark:border-[#263732]">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-[#DCE5E1] dark:border-[#263732] bg-[#EDF6F2] dark:bg-[#13221D] text-[#146C53] dark:text-[#6AD1AC]">
                      {block.headers.map((header, hIdx) => (
                        <th key={hIdx} className="py-2.5 px-3 font-semibold">
                          {header}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E7EFEA] dark:divide-[#22312C]">
                    {block.rows.map((row, rIdx) => {
                      const tone = getRowAlertTone(row.join(' '));
                      const rowBg =
                        tone === 'critical'
                          ? 'bg-rose-50/55 dark:bg-rose-950/15'
                          : tone === 'warning'
                            ? 'bg-amber-50/55 dark:bg-amber-950/15'
                            : 'bg-white dark:bg-[#141E1B]';
                      return (
                        <tr key={rIdx} className={rowBg}>
                          {block.headers.map((_, cIdx) => (
                            <td
                              key={cIdx}
                              className={`py-2.5 px-3 align-top break-words leading-relaxed ${
                                cIdx === 0
                                  ? 'font-semibold text-[#141E1B] dark:text-[#EDF3F1]'
                                  : 'text-[#2C3A35] dark:text-[#CBE0D8]'
                              }`}
                            >
                              {renderInlineFormatting(row[cIdx] ?? '')}
                            </td>
                          ))}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          );
        }

        return null;
      })}
    </div>
  );
};
