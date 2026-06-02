import { FileText, Code2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import type { Citation } from "@/types";

interface ContextPanelProps {
  citations: Citation[];
  onCitationClick: (filePath: string, startLine?: number) => void;
}

export function ContextPanel({ citations, onCitationClick }: ContextPanelProps) {
  const getLanguageLabel = (lang: string) => {
    if (!lang) return "Text";
    if (lang === "py") return "Python";
    if (lang === "js" || lang === "jsx") return "JavaScript";
    if (lang === "ts" || lang === "tsx") return "TypeScript";
    return lang.toUpperCase();
  };

  // Group citations by file to deduplicate references
  const groupedCitations: Record<string, {
    file: string;
    language: string;
    maxScore: number;
    chunks: {
      start_line: number;
      end_line: number;
      symbol_name: string;
      score: number;
    }[];
  }> = {};

  citations.forEach(cit => {
    if (!groupedCitations[cit.file]) {
      groupedCitations[cit.file] = {
        file: cit.file,
        language: cit.language,
        maxScore: cit.score,
        chunks: [],
      };
    }
    groupedCitations[cit.file].chunks.push({
      start_line: cit.start_line,
      end_line: cit.end_line,
      symbol_name: cit.symbol_name,
      score: cit.score,
    });
    if (cit.score > groupedCitations[cit.file].maxScore) {
      groupedCitations[cit.file].maxScore = cit.score;
    }
  });

  const uniqueGroups = Object.values(groupedCitations).sort((a, b) => b.maxScore - a.maxScore);

  return (
    <div className="flex flex-col h-full bg-[#111111] overflow-hidden select-none border-l border-[#262626]">
      {/* Header */}
      <div className="p-4 border-b border-[#262626] bg-[#111111] shrink-0 bg-[#0A0A0A]/40">
        <label className="block text-[10px] uppercase font-bold tracking-widest text-[#888888] mb-1">
          Retrieved Context
        </label>
        <span className="text-[11px] text-[#888888]">
          {uniqueGroups.length} semantic references found for the query
        </span>
      </div>

      {/* Cards List */}
      <div className="flex-1 overflow-y-auto p-4 space-y-3">
        {uniqueGroups.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center p-4">
            <FileText className="size-8 text-[#262626] mb-2" />
            <p className="text-xs text-[#888888] italic">
              No references retrieved yet. Ask a question to view semantic context.
            </p>
          </div>
        ) : (
          uniqueGroups.map((group, idx) => {
            const fileName = group.file.split(/[\\/]/).pop() || group.file;
            const matchPercentage = Math.round(group.maxScore * 100);
            
            return (
              <div
                key={idx}
                onClick={() => onCitationClick(group.file, group.chunks[0]?.start_line)}
                className="group/cit p-3 bg-[#161616] hover:bg-[#1c1c1c] border border-[#262626] hover:border-[#00FF88] rounded-lg transition-all duration-200 cursor-pointer flex flex-col gap-2 relative overflow-hidden"
              >
                {/* Accent border highlight on hover */}
                <div className="absolute top-0 left-0 w-1 h-full bg-transparent group-hover/cit:bg-[#00FF88] transition-colors" />

                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-1.5 truncate">
                    <FileText className="size-3.5 text-[#00FF88] shrink-0" />
                    <span
                      className="text-xs font-semibold text-[#E5E5E5] group-hover/cit:text-[#00FF88] truncate font-mono"
                      title={group.file}
                    >
                      {fileName}
                    </span>
                  </div>
                  <Badge
                    variant="outline"
                    className="text-[9px] py-0 px-1.5 bg-[#0A0A0A] border-[#262626] text-[#00FF88] font-mono shrink-0 rounded"
                  >
                    {matchPercentage}% Match
                  </Badge>
                </div>

                <div className="space-y-1.5 w-full mt-1">
                  {group.chunks.map((chunk, cIdx) => (
                    <div key={cIdx} className="flex flex-col gap-1 w-full bg-[#0A0A0A] p-1.5 rounded border border-[#262626]">
                      {chunk.symbol_name && (
                        <div className="flex items-center gap-1 text-[10px] text-[#888888]">
                          <Code2 className="size-3 text-[#00CC6A] shrink-0" />
                          <span className="truncate font-mono">{chunk.symbol_name}</span>
                        </div>
                      )}
                      <div className="flex items-center justify-between text-[9px] text-[#888888] font-mono pl-4">
                        <span>Lines {chunk.start_line} - {chunk.end_line}</span>
                        <span className="text-[8px] opacity-70">Score: {chunk.score.toFixed(2)}</span>
                      </div>
                    </div>
                  ))}
                </div>

                <div className="flex items-center justify-between text-[10px] text-[#888888] font-mono mt-1">
                  <span>{group.chunks.length} matching segment{group.chunks.length > 1 ? "s" : ""}</span>
                  <span className="uppercase text-[9px] tracking-wider text-[#888888] font-bold">
                    {getLanguageLabel(group.language)}
                  </span>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
