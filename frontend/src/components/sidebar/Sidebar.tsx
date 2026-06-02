import { useState } from "react";
import {
  Trash2,
  Play,
  Layers,
  FileCode,
  Clock,
  ChevronDown,
  Globe,
  Search,
  MessageSquare
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import { FileTree } from "./FileTree";
import { buildFileTree } from "../../lib/tree";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { IngestionStatus, RepoStats, ChatSession } from "../../types";

interface SidebarProps {
  repos: string[];
  selectedRepoId: string | null;
  onSelectRepo: (repoId: string | null) => void;
  onDeleteRepo: (repoId: string) => void;
  onIngestRepo: (url: string, customId?: string) => void;
  ingestionStatus: IngestionStatus | null;
  ingestingRepoId: string | null;
  repoStats: RepoStats | null;
  repoFiles: string[];
  isLoadingFiles: boolean;
  isDeletingRepo: boolean;
  onFileClick: (path: string) => void;
  activeFilePath?: string | null;
  chatSessions?: ChatSession[];
  activeSessionId?: string | null;
  onSelectSession?: (id: string) => void;
  onDeleteSession?: (id: string) => void;
}

export function Sidebar({
  repos,
  selectedRepoId,
  onSelectRepo,
  onDeleteRepo,
  onIngestRepo,
  ingestionStatus,
  ingestingRepoId,
  repoStats,
  repoFiles,
  isLoadingFiles,
  isDeletingRepo,
  onFileClick,
  activeFilePath,
  chatSessions = [],
  activeSessionId,
  onSelectSession,
  onDeleteSession,
}: SidebarProps) {
  const [repoUrl, setRepoUrl] = useState("");
  const [customId, setCustomId] = useState("");
  const [localSelected, setLocalSelected] = useState(false);
  const [ingestMode, setIngestMode] = useState<"url" | "local">("url");
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [validationError, setValidationError] = useState("");
  const [bottomTab, setBottomTab] = useState<"explorer" | "history">("explorer");
  const [fileSearch, setFileSearch] = useState("");
  const [repoToDelete, setRepoToDelete] = useState<string | null>(null);

  const getRepoNameFromPath = (path: string): string => {
    if (!path) return "";
    const normalized = path.replace(/\\/g, "/").trim();
    const cleaned = normalized.replace(/\/+$/, "");
    const parts = cleaned.split("/");
    const lastPart = parts[parts.length - 1] || "";
    return lastPart.replace(/\.git$/, "");
  };

  const handlePathChange = (path: string) => {
    setRepoUrl(path);
    if (path.trim()) {
      setLocalSelected(true);
      const guessedName = getRepoNameFromPath(path);
      setCustomId(guessedName);
    } else {
      setLocalSelected(false);
      setCustomId("");
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setValidationError("");

    const path = repoUrl.trim();
    if (!path) {
      setValidationError(
        ingestMode === "local" ? "Local path cannot be empty." : "GitHub URL cannot be empty."
      );
      return;
    }

    if (ingestMode === "local") {
      const isWinPath = /^[a-zA-Z]:[\\/]/.test(path);
      const isUnixPath = path.startsWith("/");
      
      if (!isWinPath && !isUnixPath) {
        setValidationError("Please enter a valid absolute path (e.g. D:\\Projects\\MyRepo or /var/projects/MyRepo).");
        return;
      }
      
      const pathPart = isWinPath ? path.substring(2) : path;
      if (/[<>:"|?*]/.test(pathPart)) {
        setValidationError("The path contains invalid characters (e.g. <, >, :, \", |, ?, *).");
        return;
      }
    } else {
      if (!path.startsWith("http://") && !path.startsWith("https://") && !path.includes("github.com")) {
        setValidationError("Please enter a valid GitHub repository URL.");
        return;
      }
    }

    const calculatedId = customId.trim() || getRepoNameFromPath(path);
    if (!calculatedId) {
      setValidationError("Could not determine repository name. Please enter a Repo ID.");
      return;
    }

    onIngestRepo(path, calculatedId);
    setRepoUrl("");
    setCustomId("");
    setLocalSelected(false);
  };

  // Filter files if search is active
  const filteredFiles = fileSearch.trim()
    ? repoFiles.filter(f => f.toLowerCase().includes(fileSearch.toLowerCase()))
    : repoFiles;
    
  // Convert flat files into hierarchical TreeNode nodes
  const treeNodes = buildFileTree(filteredFiles);

  // Helper to map status to progress value
  const getProgressPercentage = (status: IngestionStatus | null) => {
    if (!status) return 0;
    switch (status.status) {
      case "queued": return 5;
      case "resolving": return 20;
      case "chunking": return 40;
      case "embedding":
        if (status.total > 0) {
          return 40 + Math.min(Math.round((status.processed / status.total) * 55), 55);
        }
        return 60;
      case "done": return 100;
      case "error": return 100;
      default: return 0;
    }
  };

  const getStatusColor = (status: string) => {
    switch (status) {
      case "done": return "text-[#00FF88]";
      case "error": return "text-[#FF5F5F]";
      case "embedding":
      case "chunking":
      case "resolving":
        return "text-[#00CC6A] animate-pulse";
      default: return "text-[#888888]";
    }
  };

  return (
    <div className="flex flex-col h-full bg-[#111111] overflow-hidden select-none border-r border-[#262626]">
      {/* CodeMind App Branding */}
      <div className="p-4 border-b border-[#262626] flex items-center gap-2 select-none shrink-0 bg-[#0A0A0A]/40">
        <div className="h-6 w-6 rounded-lg bg-[#00FF88] flex items-center justify-center font-bold text-[#0A0A0A] text-sm tracking-tighter">
          C
        </div>
        <div className="flex flex-col">
          <span className="font-bold text-sm tracking-tight text-[#E5E5E5]">CodeMind</span>
          <span className="text-[9px] text-[#888888] font-medium leading-none">Local Codebase Explorer</span>
        </div>
      </div>

      {/* Unified Repository Selector Dropdown */}
      <div className="p-4 border-b border-[#262626] shrink-0 relative">
        <label className="block text-[10px] uppercase font-bold tracking-widest text-[#888888] mb-1.5">
          Select Index
        </label>
        
        <div className="relative">
          <button
            type="button"
            onClick={() => setDropdownOpen(!dropdownOpen)}
            className="w-full bg-[#161616] border border-[#262626] rounded-lg px-3 py-2 text-xs text-left text-[#E5E5E5] focus:outline-none focus:border-[#00FF88] flex items-center justify-between"
          >
            <span className="truncate pr-4 font-mono">
              {selectedRepoId || "No active repository"}
            </span>
            <ChevronDown className={`size-3.5 text-[#888888] transition-transform duration-200 ${dropdownOpen ? "rotate-180" : ""}`} />
          </button>

          {dropdownOpen && (
            <>
              <div className="fixed inset-0 z-30" onClick={() => setDropdownOpen(false)} />
              <div className="absolute left-0 right-0 mt-1 bg-[#161616] border border-[#262626] rounded-lg shadow-xl max-h-60 overflow-y-auto z-40 p-1 space-y-0.5">
                {repos.length === 0 ? (
                  <div className="p-3 text-center text-xs text-[#888888] italic">
                    No repositories indexed
                  </div>
                ) : (
                  repos.map((repo) => (
                    <div
                      key={repo}
                      onClick={() => {
                        onSelectRepo(repo);
                        setDropdownOpen(false);
                      }}
                      className={`group/item flex items-center justify-between px-2.5 py-1.5 rounded-md text-xs font-mono transition-colors cursor-pointer ${
                        selectedRepoId === repo
                          ? "bg-[#0A0A0A] text-[#00FF88] border border-[#262626]"
                          : "text-[#E5E5E5] hover:bg-[#111111] hover:text-[#00FF88]"
                      }`}
                    >
                      <span className="truncate pr-2">{repo}</span>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="size-5 opacity-0 group-hover/item:opacity-100 text-[#888888] hover:text-[#FF5F5F] hover:bg-[#FF5F5F]/10 rounded shrink-0 transition-opacity"
                        onClick={(e) => {
                          e.stopPropagation();
                          setRepoToDelete(repo);
                        }}
                        disabled={isDeletingRepo}
                      >
                        <Trash2 className="size-3" />
                      </Button>
                    </div>
                  ))
                )}
              </div>
            </>
          )}
        </div>
      </div>

      {/* Repository Stats Dashboard */}
      {selectedRepoId && (
        <div className="p-4 border-b border-[#262626] bg-[#161616]/30 shrink-0 flex flex-col gap-3">
          <div className="grid grid-cols-2 gap-2 text-xs">
            <div className="p-2 bg-[#161616] border border-[#262626] rounded-lg">
              <div className="flex items-center gap-1 text-[#888888] text-[10px] mb-0.5">
                <Layers className="size-3 text-[#00FF88]" />
                <span>Indexed Chunks</span>
              </div>
              <span className="font-semibold text-xs text-[#E5E5E5] font-mono">
                {repoStats ? repoStats.chunk_count : "—"}
              </span>
            </div>
            <div className="p-2 bg-[#161616] border border-[#262626] rounded-lg">
              <div className="flex items-center gap-1 text-[#888888] text-[10px] mb-0.5">
                <FileCode className="size-3 text-[#00FF88]" />
                <span>Indexed Files</span>
              </div>
              <span className="font-semibold text-xs text-[#E5E5E5] font-mono">
                {repoFiles.length || "—"}
              </span>
            </div>
          </div>
          
          <Button
            variant="outline"
            onClick={() => setRepoToDelete(selectedRepoId)}
            className="w-full h-8 text-[10px] bg-[#111111] border-[#262626] text-[#FF5F5F] hover:bg-[#FF5F5F]/10 hover:border-[#FF5F5F]/30 hover:text-[#FF5F5F] transition-colors shadow-none"
          >
            <Trash2 className="size-3 mr-1.5" />
            Delete Active Repository
          </Button>
        </div>
      )}

      {/* Ingestion Control (Only Once!) */}
      <div className="p-4 border-b border-[#262626] shrink-0">
        <div className="flex items-center justify-between mb-2">
          <label className="block text-[10px] uppercase font-bold tracking-widest text-[#888888]">
            Ingest Repository
          </label>
          <div className="flex bg-[#161616] border border-[#262626] rounded p-0.5 text-[9px] font-semibold text-[#888888] w-[65%]">
            <button
              type="button"
              onClick={() => { setIngestMode("url"); setLocalSelected(false); setRepoUrl(""); setValidationError(""); }}
              className={`flex-1 text-center py-0.5 rounded transition-all ${ingestMode === "url" ? "bg-[#262626] text-[#00FF88]" : ""}`}
            >
              GitHub URL
            </button>
            <button
              type="button"
              onClick={() => { setIngestMode("local"); setLocalSelected(false); setRepoUrl(""); setValidationError(""); }}
              className={`flex-1 text-center py-0.5 rounded transition-all ${ingestMode === "local" ? "bg-[#262626] text-[#00FF88]" : ""}`}
            >
              Local Repository
            </button>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-col gap-2">
          {ingestMode === "url" ? (
            <div className="flex flex-col gap-1">
              <div className="relative">
                <Input
                  type="text"
                  placeholder="https://github.com/user/repo"
                  value={repoUrl}
                  onChange={(e) => {
                    setRepoUrl(e.target.value);
                    setValidationError("");
                    if (e.target.value.trim()) {
                      setCustomId(getRepoNameFromPath(e.target.value));
                    } else {
                      setCustomId("");
                    }
                  }}
                  className="bg-[#161616] border-[#262626] text-xs focus-visible:ring-[#00FF88] text-[#E5E5E5] placeholder-[#888888] h-8 pr-7"
                />
                <Globe className="absolute right-2 top-1/2 -translate-y-1/2 size-3.5 text-[#888888]" />
              </div>
              <span className="text-[10px] text-[#888888] font-mono leading-none">
                Example: https://github.com/user/repo
              </span>
            </div>
          ) : (
            <div className="flex flex-col gap-2">
              <Input
                type="text"
                placeholder="D:\Projects\MyRepo"
                value={repoUrl}
                onChange={(e) => {
                  handlePathChange(e.target.value);
                  setValidationError("");
                }}
                className="bg-[#161616] border-[#262626] text-xs focus-visible:ring-[#00FF88] text-[#E5E5E5] placeholder-[#888888] h-8 w-full"
              />

              {localSelected && repoUrl.trim() && (
                <div className="space-y-1 p-2 bg-[#161616] border-[#262626] rounded-lg animate-in fade-in slide-in-from-top-1 duration-150">
                  <div className="text-[9px] text-[#888888] font-bold uppercase tracking-wider">
                    Selected Local Repository:
                  </div>
                  <div className="text-xs text-[#00FF88] font-mono flex items-center gap-1">
                    <span className="text-[#00FF88] font-semibold">✓</span>
                    <span className="truncate">{repoUrl}</span>
                  </div>
                  <div className="text-[9px] text-[#888888] font-mono">
                    Repository Name: <span className="text-[#E5E5E5] font-semibold">{customId || getRepoNameFromPath(repoUrl)}</span>
                  </div>
                </div>
              )}
            </div>
          )}

          {validationError && (
            <div className="text-[10px] text-[#FF5F5F] font-semibold">
              {validationError}
            </div>
          )}

          <div className="flex items-center justify-between mt-1 gap-2">
            <Input
              type="text"
              placeholder="Repo ID (Optional)"
              value={customId}
              onChange={(e) => setCustomId(e.target.value)}
              className="bg-[#161616] border-[#262626] text-[10px] placeholder-[#888888] h-8 flex-1"
            />
            <Button
              type="submit"
              size="sm"
              className="bg-[#161616] hover:bg-[#00FF88] border border-[#262626] hover:text-[#0A0A0A] text-[#00FF88] text-xs px-4 transition-colors h-8 gap-1 font-semibold"
            >
              <Play className="size-3 fill-current" />
              Ingest
            </Button>
          </div>
        </form>

        {/* Progress block */}
        {ingestionStatus && ingestingRepoId && (
          <div className="mt-3 p-3 bg-[#161616] border border-[#262626] rounded-lg">
            <div className="flex items-center justify-between text-xs mb-1.5">
              <span className="font-semibold text-xs text-[#E5E5E5] truncate max-w-[130px]" title={ingestingRepoId}>
                {ingestingRepoId}
              </span>
              <span className={`font-mono text-[9px] font-bold uppercase ${getStatusColor(ingestionStatus.status)}`}>
                {ingestionStatus.status}
              </span>
            </div>
            
            <Progress value={getProgressPercentage(ingestionStatus)} className="h-1 bg-[#262626]" />

            <div className="flex items-center justify-between text-[9px] text-[#888888] mt-2 font-mono">
              <span>
                {ingestionStatus.status === "embedding" ? `${ingestionStatus.processed}/${ingestionStatus.total} chunks` : "Working..."}
              </span>
              {ingestionStatus.elapsed_sec !== null && (
                <div className="flex items-center gap-0.5">
                  <Clock className="size-2.5" />
                  <span>{ingestionStatus.elapsed_sec}s</span>
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Bottom Tabs: Explorer / History */}
      <div className="flex-1 flex flex-col min-h-0 bg-[#0A0A0A]/20">
        <div className="px-4 py-3 border-b border-[#262626] flex flex-col gap-2 shrink-0 bg-[#161616]/30">
          <div className="flex items-center justify-between">
            <div className="flex bg-[#0A0A0A] border border-[#262626] rounded p-0.5 text-[9px] font-semibold text-[#888888] w-[140px]">
              <button
                type="button"
                onClick={() => setBottomTab("explorer")}
                className={`flex-1 text-center py-1 rounded transition-all ${bottomTab === "explorer" ? "bg-[#262626] text-[#00FF88]" : "hover:text-[#E5E5E5]"}`}
              >
                EXPLORER
              </button>
              <button
                type="button"
                onClick={() => setBottomTab("history")}
                className={`flex-1 text-center py-1 rounded transition-all ${bottomTab === "history" ? "bg-[#262626] text-[#00FF88]" : "hover:text-[#E5E5E5]"}`}
              >
                HISTORY
              </button>
            </div>
            {selectedRepoId && bottomTab === "explorer" && (
              <Badge variant="outline" className="text-[9px] font-mono text-[#00FF88] px-1 bg-[#0A0A0A] border-[#262626] rounded select-none">
                active
              </Badge>
            )}
          </div>
          
          {bottomTab === "explorer" && selectedRepoId && (
            <div className="relative mt-1">
              <Input
                type="text"
                placeholder="Search files..."
                value={fileSearch}
                onChange={(e) => setFileSearch(e.target.value)}
                className="h-7 text-[10px] bg-[#0A0A0A] border-[#262626] text-[#E5E5E5] placeholder-[#888888] focus-visible:ring-[#00FF88] rounded pl-7"
              />
              <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 size-3 text-[#888888]" />
            </div>
          )}
        </div>

        <div className="flex-1 overflow-y-auto p-2">
          {bottomTab === "explorer" ? (
            <>
              {isLoadingFiles ? (
                <div className="flex flex-col gap-2 p-2">
                  <div className="h-4 bg-[#161616] rounded animate-pulse border border-[#262626]" />
                  <div className="h-4 bg-[#161616] rounded animate-pulse border border-[#262626] w-[80%]" />
                  <div className="h-4 bg-[#161616] rounded animate-pulse border border-[#262626] w-[90%]" />
                  <div className="h-4 bg-[#161616] rounded animate-pulse border border-[#262626] w-[60%]" />
                </div>
              ) : !selectedRepoId ? (
                <div className="p-4 text-center text-xs text-[#888888] italic font-sans select-none flex flex-col items-center gap-3 mt-4">
                  <Layers className="size-8 opacity-20" />
                  <span>Select a repository to explore files</span>
                </div>
              ) : (
                <FileTree nodes={treeNodes} onFileClick={onFileClick} activeFilePath={activeFilePath} />
              )}
            </>
          ) : (
            <div className="flex flex-col gap-1 p-1">
              {!selectedRepoId ? (
                <div className="p-4 text-center text-xs text-[#888888] italic font-sans select-none flex flex-col items-center gap-3 mt-4">
                  <MessageSquare className="size-8 opacity-20" />
                  <span>Select a repository to view history</span>
                </div>
              ) : chatSessions.length === 0 ? (
                <div className="p-4 text-center text-[11px] text-[#888888] italic font-sans select-none mt-4">
                  No chat history for this repository yet.
                </div>
              ) : (
                chatSessions
                  .sort((a, b) => b.updatedAt - a.updatedAt)
                  .map((session) => (
                  <div
                    key={session.id}
                    onClick={() => onSelectSession?.(session.id)}
                    className={`group/history flex items-center justify-between px-2.5 py-2 rounded-md text-xs transition-colors cursor-pointer border ${
                      activeSessionId === session.id
                        ? "bg-[#161616] border-[#00FF88]/30"
                        : "bg-transparent border-transparent hover:bg-[#111111] hover:border-[#262626]"
                    }`}
                  >
                    <div className="flex flex-col gap-0.5 truncate flex-1 pr-2">
                      <span className={`truncate font-semibold ${activeSessionId === session.id ? "text-[#00FF88]" : "text-[#E5E5E5]"}`}>
                        {session.title}
                      </span>
                      <span className="text-[9px] text-[#888888] font-mono">
                        {new Date(session.updatedAt).toLocaleDateString()} {new Date(session.updatedAt).toLocaleTimeString([], {hour: '2-digit', minute:'2-digit'})}
                      </span>
                    </div>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="size-5 opacity-0 group-hover/history:opacity-100 text-[#888888] hover:text-[#FF5F5F] hover:bg-[#FF5F5F]/10 rounded shrink-0 transition-opacity"
                      onClick={(e) => {
                        e.stopPropagation();
                        onDeleteSession?.(session.id);
                      }}
                      title="Delete Session"
                    >
                      <Trash2 className="size-3" />
                    </Button>
                  </div>
                ))
              )}
            </div>
          )}
        </div>
      </div>

      {/* Delete Confirmation Modal */}
      <Dialog open={!!repoToDelete} onOpenChange={(open) => !open && setRepoToDelete(null)}>
        <DialogContent className="bg-[#111111] border-[#262626] text-[#E5E5E5] sm:max-w-md [&>button]:text-[#888888]">
          <DialogHeader>
            <DialogTitle className="text-[#E5E5E5]">Delete Repository</DialogTitle>
            <DialogDescription className="text-[#888888]">
              This will permanently remove all indexed chunks, embeddings, metadata, and retrieval data for this repository.
            </DialogDescription>
          </DialogHeader>
          
          <div className="bg-[#0A0A0A] border border-[#262626] p-3 rounded-lg flex items-center justify-between my-2">
             <span className="text-xs text-[#888888] font-bold tracking-wider uppercase">Repository</span>
             <span className="text-sm font-mono text-[#FF5F5F] font-semibold truncate max-w-[200px]">{repoToDelete}</span>
          </div>

          <DialogFooter className="border-t-0 bg-transparent px-0 pb-0 mt-4 sm:justify-end flex-row gap-2">
            <Button
              variant="outline"
              onClick={() => setRepoToDelete(null)}
              className="bg-[#161616] border-[#262626] text-[#E5E5E5] hover:bg-[#1c1c1c] hover:text-[#E5E5E5]"
            >
              Cancel
            </Button>
            <Button
              variant="destructive"
              disabled={isDeletingRepo}
              onClick={() => {
                if (repoToDelete) {
                  onDeleteRepo(repoToDelete);
                  setRepoToDelete(null);
                }
              }}
              className="bg-[#FF5F5F]/10 text-[#FF5F5F] hover:bg-[#FF5F5F] hover:text-[#0A0A0A] border border-[#FF5F5F]/20 transition-colors"
            >
              {isDeletingRepo ? "Deleting..." : "Delete Repository"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

// Small Badge Component shim for Sidebar
function Badge({ children, className, variant: _variant, ...props }: React.ComponentProps<"span"> & { variant?: string }) {
  return (
    <span
      className={`inline-flex items-center rounded-md px-1.5 py-0.5 text-[9px] font-medium ring-1 ring-inset ${className}`}
      {...props}
    >
      {children}
    </span>
  );
}
