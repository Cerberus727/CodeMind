import { useState, useEffect } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { TooltipProvider } from "@/components/ui/tooltip";
import { AnimatePresence, motion } from "framer-motion";
import { CheckCircle2, AlertCircle } from "lucide-react";
import { AppLayout } from "./layouts/AppLayout";
import { Sidebar } from "./components/sidebar/Sidebar";
import { ChatArea } from "./components/chat/ChatArea";
import { ContextPanel } from "./components/context/ContextPanel";
import { FilePreviewDrawer } from "./components/context/FilePreviewDrawer";
import {
  useHealth,
  useRepos,
  useRepoStats,
  useRepoFiles,
  useIngestionStatus,
  useDeleteRepo,
  useIngestRepo,
} from "./hooks/useApi";
import { api } from "./services/api";
import type { ChatMessage, Citation, ChatSession } from "./types";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      refetchOnWindowFocus: false,
      retry: false,
    },
  },
});

function AppContent() {
  const [selectedRepoId, setSelectedRepoId] = useState<string | null>(() => {
    return localStorage.getItem("selectedRepoId");
  });
  const [ingestingRepoId, setIngestingRepoId] = useState<string | null>(null);
  const [previewFilePath, setPreviewFilePath] = useState<string | null>(null);
  const [previewStartLine, setPreviewStartLine] = useState<number | null>(null);
  
  const [toast, setToast] = useState<{ message: string; type: "success" | "error" } | null>(null);
  
  const showToast = (message: string, type: "success" | "error") => {
    setToast({ message, type });
  };

  useEffect(() => {
    if (toast) {
      const timer = setTimeout(() => setToast(null), 4000);
      return () => clearTimeout(timer);
    }
  }, [toast]);
  
  // Independent chat history per repository
  const [chatSessions, setChatSessions] = useState<ChatSession[]>(() => {
    try {
      const stored = localStorage.getItem("chatSessions");
      if (stored) return JSON.parse(stored);
    } catch (e) {
      console.error("Failed to parse chat sessions", e);
    }
    return [];
  });
  
  const [activeSessionId, setActiveSessionId] = useState<string | null>(() => {
    return localStorage.getItem("activeSessionId");
  });

  const [isStreaming, setIsStreaming] = useState(false);
  const [abortController, setAbortController] = useState<AbortController | null>(null);

  // Sync to localStorage
  useEffect(() => {
    localStorage.setItem("chatSessions", JSON.stringify(chatSessions));
  }, [chatSessions]);

  useEffect(() => {
    if (activeSessionId) {
      localStorage.setItem("activeSessionId", activeSessionId);
    } else {
      localStorage.removeItem("activeSessionId");
    }
  }, [activeSessionId]);

  useEffect(() => {
    if (selectedRepoId) {
      localStorage.setItem("selectedRepoId", selectedRepoId);
      // Auto-select most recent session for this repo if activeSessionId doesn't belong to it
      const repoSessions = chatSessions.filter(s => s.repoId === selectedRepoId);
      if (repoSessions.length > 0) {
        const currentActive = repoSessions.find(s => s.id === activeSessionId);
        if (!currentActive) {
          // Sort by updatedAt desc
          repoSessions.sort((a, b) => b.updatedAt - a.updatedAt);
          setActiveSessionId(repoSessions[0].id);
        }
      } else {
        setActiveSessionId(null);
      }
    } else {
      localStorage.removeItem("selectedRepoId");
      setActiveSessionId(null);
    }
    setPreviewFilePath(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedRepoId]);

  // Keydown listener for Esc keyboard shortcut
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setPreviewFilePath(null);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  // API Queries & Mutations
  const healthQuery = useHealth();
  const reposQuery = useRepos();
  const repoStatsQuery = useRepoStats(selectedRepoId);
  const repoFilesQuery = useRepoFiles(selectedRepoId);
  const deleteRepoMutation = useDeleteRepo();
  const ingestRepoMutation = useIngestRepo();

  // Ingestion status polling
  const isIngesting = !!ingestingRepoId;
  const ingestionStatusQuery = useIngestionStatus(ingestingRepoId, isIngesting);

  // Handle ingestion completion or error
  useEffect(() => {
    if (ingestionStatusQuery.data && ingestingRepoId) {
      const { status, error } = ingestionStatusQuery.data;
      if (status === "done") {
        reposQuery.refetch();
        setSelectedRepoId(ingestingRepoId);
        showToast(`Repository "${ingestingRepoId}" indexed successfully!`, "success");
        setIngestingRepoId(null);
      } else if (status === "error") {
        reposQuery.refetch();
        showToast(`Ingestion failed: ${error || "Unknown backend error"}`, "error");
        setIngestingRepoId(null);
      }
    }
  }, [ingestionStatusQuery.data, ingestingRepoId, reposQuery]);

  // Handle repository selection
  const handleSelectRepo = (repoId: string | null) => {
    setSelectedRepoId(repoId);
  };

  // Handle repository deletion
  const handleDeleteRepo = async (repoId: string) => {
    try {
      await deleteRepoMutation.mutateAsync(repoId);
      if (selectedRepoId === repoId) {
        setSelectedRepoId(null);
      }
      setChatSessions((prev) => prev.filter(s => s.repoId !== repoId));
      showToast(`Repository index deleted.`, "success");
    } catch (e: any) {
      console.error("Delete failed:", e);
      showToast(`Delete failed: ${e.message || "Unknown error"}`, "error");
    }
  };

  // Handle starting repository ingestion
  const handleIngestRepo = async (source: string, customId?: string) => {
    try {
      const data = await ingestRepoMutation.mutateAsync({ source, repoId: customId });
      setIngestingRepoId(data.repo_id);
      showToast(`Ingestion queued for repository: ${data.repo_id}`, "success");
    } catch (e: any) {
      console.error("Ingestion request failed:", e);
      const errMsg = e.response?.data?.detail || e.message || "Failed to connect to backend.";
      showToast(`Ingestion request failed: ${errMsg}`, "error");
    }
  };

  const handleFileClick = (path: string, startLine?: number) => {
    setPreviewFilePath(path);
    setPreviewStartLine(startLine || null);
  };
  
  const handleNewChat = () => {
    if (!selectedRepoId) return;
    const newSessionId = Math.random().toString(36).substring(7);
    const newSession: ChatSession = {
      id: newSessionId,
      repoId: selectedRepoId,
      title: "New Chat",
      messages: [],
      updatedAt: Date.now(),
    };
    setChatSessions((prev) => [newSession, ...prev]);
    setActiveSessionId(newSessionId);
  };

  const handleDeleteSession = (sessionId: string) => {
    setChatSessions((prev) => prev.filter(s => s.id !== sessionId));
    if (activeSessionId === sessionId) {
      setActiveSessionId(null);
    }
  };

  const handleStopGeneration = () => {
    if (abortController) {
      abortController.abort();
      setAbortController(null);
      setIsStreaming(false);
    }
  };

  const activeSession = chatSessions.find(s => s.id === activeSessionId);
  const activeMessages = activeSession ? activeSession.messages : [];

  // Active citations is derived from the last assistant message's citations list
  const activeCitations = (() => {
    if (activeMessages.length === 0) return [];
    for (let i = activeMessages.length - 1; i >= 0; i--) {
      const msg = activeMessages[i];
      if (msg.role === "assistant" && msg.citations && msg.citations.length > 0) {
        return msg.citations;
      }
    }
    return [];
  })();

  // Handle sending a user message
  const handleSendMessage = async (content: string) => {
    if (!selectedRepoId || isStreaming) return;

    // Create session if it doesn't exist
    let currentSessionId = activeSessionId;
    if (!currentSessionId) {
      currentSessionId = Math.random().toString(36).substring(7);
      const title = content.length > 30 ? content.substring(0, 30) + "..." : content;
      const newSession: ChatSession = {
        id: currentSessionId,
        repoId: selectedRepoId,
        title,
        messages: [],
        updatedAt: Date.now(),
      };
      setChatSessions((prev) => [newSession, ...prev]);
      setActiveSessionId(currentSessionId);
    } else {
      // Auto-rename "New Chat" if this is the first message
      setChatSessions((prev) => prev.map(s => {
        if (s.id === currentSessionId && s.messages.length === 0 && s.title === "New Chat") {
          return { ...s, title: content.length > 30 ? content.substring(0, 30) + "..." : content };
        }
        return s;
      }));
    }

    const userMessageId = Math.random().toString(36).substring(7);
    const assistantMessageId = Math.random().toString(36).substring(7);

    const userMsg: ChatMessage = {
      id: userMessageId,
      role: "user",
      content,
    };

    const assistantMsg: ChatMessage = {
      id: assistantMessageId,
      role: "assistant",
      content: "",
      isStreaming: true,
    };

    setChatSessions((prev) => prev.map(s => {
      if (s.id === currentSessionId) {
        return {
          ...s,
          messages: [...s.messages, userMsg, assistantMsg],
          updatedAt: Date.now(),
        };
      }
      return s;
    }));

    setIsStreaming(true);
    const controller = new AbortController();
    setAbortController(controller);

    try {
      await api.streamChat(content, selectedRepoId, (event) => {
        setChatSessions((prev) => prev.map(s => {
          if (s.id === currentSessionId) {
            const updatedHistory = [...s.messages];
            const lastMsgIndex = updatedHistory.findIndex((m) => m.id === assistantMessageId);

            if (lastMsgIndex !== -1) {
              const targetMsg = { ...updatedHistory[lastMsgIndex] };

              if (event.type === "intent") {
                targetMsg.intent = event.data;
              } else if (event.type === "citations") {
                targetMsg.citations = event.data as Citation[];
              } else if (event.type === "token") {
                targetMsg.content += event.data;
              } else if (event.type === "done") {
                targetMsg.isStreaming = false;
                setIsStreaming(false);
                setAbortController(null);
              } else if (event.type === "error") {
                targetMsg.content = `\n\n**Streaming Error:** _${event.data}_\n\n`;
                targetMsg.isStreaming = false;
                setIsStreaming(false);
                setAbortController(null);
              }

              updatedHistory[lastMsgIndex] = targetMsg;
            }
            return { ...s, messages: updatedHistory, updatedAt: Date.now() };
          }
          return s;
        }));
      }, controller.signal);
    } catch (err: any) {
      if (err.name === 'AbortError') {
        // Stream aborted manually
        setChatSessions((prev) => prev.map(s => {
          if (s.id === currentSessionId) {
            const updatedHistory = [...s.messages];
            const lastMsgIndex = updatedHistory.findIndex((m) => m.id === assistantMessageId);
            if (lastMsgIndex !== -1) {
              updatedHistory[lastMsgIndex] = {
                ...updatedHistory[lastMsgIndex],
                isStreaming: false,
              };
            }
            return { ...s, messages: updatedHistory };
          }
          return s;
        }));
        return;
      }
      console.error("Chat error:", err);
      setChatSessions((prev) => prev.map(s => {
        if (s.id === currentSessionId) {
          const updatedHistory = [...s.messages];
          const lastMsgIndex = updatedHistory.findIndex((m) => m.id === assistantMessageId);

          if (lastMsgIndex !== -1) {
            updatedHistory[lastMsgIndex] = {
              ...updatedHistory[lastMsgIndex],
              content: `**Error:** Failed to connect to server. Check if backend is running on http://localhost:8000.`,
              isStreaming: false,
            };
          }
          return { ...s, messages: updatedHistory };
        }
        return s;
      }));
      setIsStreaming(false);
      setAbortController(null);
    }
  };

  const ollamaOk = healthQuery.data?.ollama ?? false;
  const apiConnected = healthQuery.isSuccess;

  // Sidebar element
  const sidebar = (
    <Sidebar
      repos={reposQuery.data || []}
      selectedRepoId={selectedRepoId}
      onSelectRepo={handleSelectRepo}
      onDeleteRepo={handleDeleteRepo}
      onIngestRepo={handleIngestRepo}
      ingestionStatus={ingestionStatusQuery.data || null}
      ingestingRepoId={ingestingRepoId}
      repoStats={repoStatsQuery.data || null}
      repoFiles={repoFilesQuery.data || []}
      isLoadingFiles={repoFilesQuery.isLoading}
      isDeletingRepo={deleteRepoMutation.isPending}
      onFileClick={handleFileClick}
      activeFilePath={previewFilePath}
      chatSessions={chatSessions.filter(s => s.repoId === selectedRepoId)}
      activeSessionId={activeSessionId}
      onSelectSession={setActiveSessionId}
      onDeleteSession={handleDeleteSession}
    />
  );

  // Context element
  const context = (
    <ContextPanel
      citations={activeCitations}
      onCitationClick={handleFileClick}
    />
  );

  return (
    <>
      <AppLayout
        sidebarContent={sidebar}
        contextContent={context}
        ollamaOk={ollamaOk}
        apiConnected={apiConnected}
      >
        <ChatArea
          messages={activeMessages}
          selectedRepoId={selectedRepoId}
          onSendMessage={handleSendMessage}
          isStreaming={isStreaming}
          onStopGeneration={handleStopGeneration}
          onNewChat={handleNewChat}
        />
      </AppLayout>

      {/* Conditionally rendered Slide-Over Preview Drawer */}
      <AnimatePresence>
        {previewFilePath && (
          <FilePreviewDrawer
            repoId={selectedRepoId}
            filePath={previewFilePath}
            startLine={previewStartLine}
            onClose={() => { setPreviewFilePath(null); setPreviewStartLine(null); }}
          />
        )}
      </AnimatePresence>

      {/* Toast Notification */}
      <AnimatePresence>
        {toast && (
          <motion.div
            initial={{ opacity: 0, y: 50, scale: 0.95 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 20, scale: 0.95 }}
            className={`fixed bottom-6 right-6 z-50 flex items-center gap-3 px-4 py-3 rounded-lg border shadow-2xl font-sans text-xs font-semibold ${
              toast.type === "success"
                ? "bg-[#0A0A0A] border-[#00FF88] text-[#00FF88] shadow-[#00FF88]/10"
                : "bg-[#0A0A0A] border-[#FF5F5F] text-[#FF5F5F] shadow-[#FF5F5F]/10"
            }`}
          >
            {toast.type === "success" ? (
              <CheckCircle2 className="size-4 shrink-0 text-[#00FF88]" />
            ) : (
              <AlertCircle className="size-4 shrink-0 text-[#FF5F5F]" />
            )}
            <span className="text-[#E5E5E5]">{toast.message}</span>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <AppContent />
      </TooltipProvider>
    </QueryClientProvider>
  );
}
