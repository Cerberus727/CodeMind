import { useState, useEffect } from "react";
import { X, Search, Copy, Check, FileText, Network, GitMerge, Share2 } from "lucide-react";
import { Prism as SyntaxHighlighter } from "react-syntax-highlighter";
import { atomDark } from "react-syntax-highlighter/dist/esm/styles/prism";
import { motion } from "framer-motion";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { api } from "../../services/api";

interface FilePreviewDrawerProps {
  repoId: string | null;
  filePath: string | null;
  startLine?: number | null;
  onClose: () => void;
}

export function FilePreviewDrawer({
  repoId,
  filePath,
  startLine,
  onClose,
}: FilePreviewDrawerProps) {
  const [content, setContent] = useState<string>("");
  const [isLoading, setIsLoading] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Fetch file content when repoId or filePath changes
  useEffect(() => {
    if (!repoId || !filePath) return;

    setIsLoading(true);
    setError(null);
    setContent("");
    setSearchQuery("");

    api
      .getRepoFile(repoId, filePath)
      .then((data) => {
        setContent(data);
      })
      .catch((err) => {
        console.error("Failed to load file:", err);
        setError("Failed to retrieve file contents from backend.");
      })
      .finally(() => {
        setIsLoading(false);
      });
  }, [repoId, filePath]);

  // Auto-scroll to start line once content is loaded
  useEffect(() => {
    if (!isLoading && content && startLine) {
      setTimeout(() => {
        const el = document.getElementById(`line-${startLine}`);
        if (el) {
          el.scrollIntoView({ behavior: "smooth", block: "center" });
        }
      }, 300);
    }
  }, [isLoading, content, startLine]);

  const handleCopyPath = () => {
    if (!filePath) return;
    navigator.clipboard.writeText(filePath);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const getLanguage = (file: string | null) => {
    if (!file) return "javascript";
    const ext = file.split(".").pop();
    if (ext === "py") return "python";
    if (ext === "js" || ext === "jsx") return "javascript";
    if (ext === "ts" || ext === "tsx") return "typescript";
    if (ext === "json") return "json";
    if (ext === "md") return "markdown";
    return "javascript";
  };

  const lines = content.split("\n");
  const language = getLanguage(filePath);

  // Line highlighting props callback for search query match and active line
  const getLineProps = (lineNumber: number) => {
    const lineContent = lines[lineNumber - 1] || "";
    const isSearchMatch =
      searchQuery.trim() !== "" &&
      lineContent.toLowerCase().includes(searchQuery.toLowerCase());
    
    const isActiveLine = startLine === lineNumber;

    const backgroundColor = isSearchMatch 
      ? "rgba(0, 255, 136, 0.12)" 
      : isActiveLine 
        ? "rgba(255, 255, 255, 0.08)" 
        : "transparent";
        
    const borderLeft = isSearchMatch 
      ? "2px solid #00FF88" 
      : isActiveLine 
        ? "2px solid #E5E5E5" 
        : "2px solid transparent";

    return {
      id: `line-${lineNumber}`,
      style: {
        display: "block",
        backgroundColor,
        borderLeft,
        paddingLeft: "4px",
      },
    };
  };

  if (!filePath) return null;

  return (
    <div className="fixed inset-y-0 right-0 z-50 flex select-text">
      {/* Backdrop */}
      <div className="fixed inset-0 bg-black/50 backdrop-blur-xs z-30" onClick={onClose} />

      {/* Drawer Container */}
      <motion.div
        initial={{ x: "100%" }}
        animate={{ x: 0 }}
        exit={{ x: "100%" }}
        transition={{ type: "tween", duration: 0.25, ease: "easeOut" }}
        className="relative w-[600px] max-w-[90vw] h-full bg-[#111111] border-l border-[#262626] flex flex-col z-40 shadow-2xl"
      >
        {/* Drawer Header */}
        <div className="p-4 border-b border-[#262626] bg-[#161616] flex flex-col gap-3 shrink-0">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1.5 truncate max-w-[80%] select-none">
              <FileText className="size-4 text-[#00FF88] shrink-0" />
              <span className="text-xs font-semibold text-[#E5E5E5] truncate font-mono">
                {filePath}
              </span>
            </div>
            
            <div className="flex items-center gap-1">
              <Button
                variant="ghost"
                size="icon"
                onClick={handleCopyPath}
                className="size-7 hover:text-[#00FF88] text-[#888888] rounded"
                title="Copy relative path"
              >
                {copied ? <Check className="size-3.5 text-[#00FF88]" /> : <Copy className="size-3.5" />}
              </Button>
              <Button
                variant="ghost"
                size="icon"
                onClick={onClose}
                className="size-7 hover:text-[#FF5F5F] text-[#888888] rounded"
              >
                <X className="size-4" />
              </Button>
            </div>
          </div>

          <div className="flex items-center justify-between gap-3">
            {/* Search box within file */}
            <div className="relative flex-1">
              <Input
                type="text"
                placeholder="Search inside file..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="bg-[#0A0A0A] border-[#262626] text-[10px] focus-visible:ring-[#00FF88] text-[#E5E5E5] placeholder-[#888888] h-7 pl-8"
                disabled={isLoading || !!error}
              />
              <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 size-3 text-[#888888]" />
              {searchQuery && (
                <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[9px] text-[#888888] font-mono select-none">
                  {lines.filter(l => l.toLowerCase().includes(searchQuery.toLowerCase())).length} found
                </span>
              )}
            </div>

            {/* Product Stubs (Coming Soon) */}
            <div className="flex items-center gap-1 shrink-0">
              <Button
                variant="outline"
                size="icon"
                disabled
                className="size-7 bg-[#0A0A0A] border-[#262626] text-[#888888] rounded opacity-50 cursor-not-allowed"
                title="Find References (Coming Soon)"
              >
                <Share2 className="size-3.5" />
              </Button>
              <Button
                variant="outline"
                size="icon"
                disabled
                className="size-7 bg-[#0A0A0A] border-[#262626] text-[#888888] rounded opacity-50 cursor-not-allowed"
                title="Call Graph (Coming Soon)"
              >
                <Network className="size-3.5" />
              </Button>
              <Button
                variant="outline"
                size="icon"
                disabled
                className="size-7 bg-[#0A0A0A] border-[#262626] text-[#888888] rounded opacity-50 cursor-not-allowed"
                title="Dependency Analysis (Coming Soon)"
              >
                <GitMerge className="size-3.5" />
              </Button>
            </div>
          </div>
        </div>

        {/* Code view area */}
        <div className="flex-1 overflow-auto p-4 bg-[#0F1115] relative font-mono text-[11px] leading-relaxed select-text">
          {isLoading ? (
            <div className="h-full flex flex-col gap-3 justify-center items-center">
              <div className="h-4 w-[60%] bg-[#161616] border border-[#262626] rounded animate-pulse" />
              <div className="h-4 w-[80%] bg-[#161616] border border-[#262626] rounded animate-pulse" />
              <div className="h-4 w-[50%] bg-[#161616] border border-[#262626] rounded animate-pulse" />
            </div>
          ) : error ? (
            <div className="h-full flex items-center justify-center text-xs text-[#FF5F5F] italic p-4 text-center">
              {error}
            </div>
          ) : (
            <SyntaxHighlighter
              language={language}
              style={atomDark}
              showLineNumbers
              wrapLines
              lineProps={getLineProps}
              customStyle={{
                background: "transparent",
                margin: 0,
                padding: 0,
                fontSize: "0.78rem",
              }}
              codeTagProps={{
                style: {
                  fontFamily: "var(--font-mono, monospace)",
                },
              }}
            >
              {content}
            </SyntaxHighlighter>
          )}
        </div>
      </motion.div>
    </div>
  );
}
