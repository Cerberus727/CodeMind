import React, { useState, useRef, useEffect } from "react";
import { Send, Terminal, Copy, Check, Info, Command, MessageSquareCode, ArrowUpRight, Plus, Download, Square } from "lucide-react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { Prism as SyntaxHighlighter } from "react-syntax-highlighter";
import { atomDark } from "react-syntax-highlighter/dist/esm/styles/prism";
import { motion, AnimatePresence } from "framer-motion";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import type { ChatMessage } from "@/types";

interface ChatAreaProps {
  messages: ChatMessage[];
  selectedRepoId: string | null;
  onSendMessage: (content: string) => void;
  isStreaming: boolean;
  onStopGeneration?: () => void;
  onNewChat?: () => void;
}

export function ChatArea({
  messages,
  selectedRepoId,
  onSendMessage,
  isStreaming,
  onStopGeneration,
  onNewChat,
}: ChatAreaProps) {
  const [input, setInput] = useState("");
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  // Auto-resize textarea
  useEffect(() => {
    const textarea = textareaRef.current;
    if (!textarea) return;
    textarea.style.height = "auto";
    textarea.style.height = `${Math.min(textarea.scrollHeight, 180)}px`;
  }, [input]);

  // Auto-scroll to bottom on new messages
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, isStreaming]);

  const handleSend = (textToSend = input) => {
    const text = textToSend.trim();
    if (!text || isStreaming || !selectedRepoId) return;
    onSendMessage(text);
    setInput("");
    if (textareaRef.current) {
      textareaRef.current.style.height = "auto";
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  const handleExport = () => {
    const mdContent = messages
      .map((m) => `**${m.role.toUpperCase()}**:\n\n${m.content}`)
      .join("\n\n---\n\n");
    const blob = new Blob([mdContent], { type: "text/markdown" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `codemind-chat-${selectedRepoId || "export"}-${Date.now()}.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const CopyCodeButton = ({ code }: { code: string }) => {
    const [copied, setCopied] = useState(false);
    const handleCopy = (e: React.MouseEvent) => {
      e.stopPropagation();
      navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    };

    return (
      <button
        onClick={handleCopy}
        className="flex items-center gap-1 hover:text-[#00FF88] transition-colors"
      >
        {copied ? (
          <>
            <Check className="size-3 text-[#00FF88]" />
            <span className="text-[#00FF88]">Copied</span>
          </>
        ) : (
          <>
            <Copy className="size-3" />
            <span>Copy</span>
          </>
        )}
      </button>
    );
  };

  const suggestedPrompts = [
    {
      title: "Where is implementation?",
      query: "Where is getAssetById implemented?",
      desc: "Find exact symbol implementation path",
    },
    {
      title: "Explain function logic",
      query: "Explain deleteAsset",
      desc: "Analyze source code structure and parameters",
    },
    {
      title: "Generate new code",
      query: "Generate getAssetByName",
      desc: "Produce code based on existing codebase patterns",
    },
    {
      title: "Show repository tree",
      query: "Show project structure",
      desc: "List folder structure and directories list",
    },
  ];

  return (
    <div className="flex-1 flex flex-col h-full bg-[#0A0A0A] overflow-hidden select-text relative">
      {/* CodeMind Chat Header */}
      <div className="px-6 py-3 border-b border-[#262626] bg-[#0A0A0A] flex items-center justify-between shrink-0 select-none">
        <div className="flex items-center gap-2">
          <Terminal className="size-4 text-[#00FF88]" />
          <span className="text-xs font-semibold text-[#888888] tracking-tight">AI Code Consultant</span>
        </div>
        
        <div className="flex items-center gap-3">
          {selectedRepoId ? (
            <div className="flex items-center gap-1.5 text-xs text-[#E5E5E5] bg-[#111111] px-2.5 py-1 rounded-full border border-[#262626]">
              <span className="h-1.5 w-1.5 rounded-full bg-[#00FF88] animate-pulse"></span>
              <span className="font-mono text-[10px]">{selectedRepoId}</span>
            </div>
          ) : (
            <span className="text-xs text-[#FF5F5F] font-semibold">Connect a workspace index to begin</span>
          )}
          
          {selectedRepoId && (
            <div className="flex items-center gap-1 ml-2 border-l border-[#262626] pl-3">
              <Button
                variant="ghost"
                size="icon"
                onClick={handleExport}
                disabled={messages.length === 0}
                className="size-7 text-[#888888] hover:text-[#00FF88] hover:bg-[#111111] rounded transition-colors disabled:opacity-50"
                title="Export Chat to Markdown"
              >
                <Download className="size-3.5" />
              </Button>
              <Button
                variant="ghost"
                size="icon"
                onClick={onNewChat}
                disabled={isStreaming}
                className="size-7 text-[#888888] hover:text-[#00FF88] hover:bg-[#111111] rounded transition-colors disabled:opacity-50"
                title="New Chat"
              >
                <Plus className="size-4" />
              </Button>
            </div>
          )}
        </div>
      </div>

      {/* Messages Feed */}
      <div className="flex-1 overflow-y-auto px-6 py-6 space-y-6">
        {messages.length === 0 ? (
          /* Welcome Screen empty state */
          <div className="h-full flex flex-col items-center justify-center max-w-2xl mx-auto space-y-8 select-none py-4">
            <div className="text-center space-y-2">
              <div className="h-12 w-12 rounded-xl bg-[#00FF88]/10 border border-[#00FF88]/30 flex items-center justify-center font-bold text-[#00FF88] text-xl mx-auto shadow-md">
                C
              </div>
              <h2 className="text-lg font-bold text-[#E5E5E5] tracking-tight mt-3">Welcome to CodeMind</h2>
              <p className="text-xs text-[#888888] max-w-md mx-auto leading-relaxed">
                Understand, navigate, and generate code with local codebase semantic indexing. Select a repository on the left to begin.
              </p>
            </div>

            {/* Suggested Queries Grid */}
            <div className="w-full space-y-3">
              <span className="block text-[10px] uppercase font-bold tracking-widest text-[#888888] text-center">
                Suggested Prompts
              </span>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {suggestedPrompts.map((p, idx) => (
                  <div
                    key={idx}
                    onClick={() => selectedRepoId && !isStreaming && handleSend(p.query)}
                    className={`p-3 bg-[#111111] border border-[#262626] rounded-xl text-left transition-all duration-200 ${
                      selectedRepoId && !isStreaming
                        ? "cursor-pointer hover:border-[#00FF88] hover:bg-[#161616]"
                        : "opacity-60 cursor-not-allowed"
                    }`}
                  >
                    <div className="flex items-center justify-between text-xs font-semibold text-[#E5E5E5] mb-1">
                      <span>{p.title}</span>
                      <ArrowUpRight className="size-3.5 text-[#888888] group-hover:text-[#00FF88]" />
                    </div>
                    <p className="text-[10px] text-[#888888] font-mono line-clamp-1">{p.query}</p>
                  </div>
                ))}
              </div>
            </div>

            {/* Keyboard Shortcuts Info */}
            <div className="p-3 bg-[#111111]/50 border border-[#262626] rounded-xl w-full flex items-center justify-around text-[10px] text-[#888888] font-mono">
              <div className="flex items-center gap-1.5">
                <Command className="size-3" />
                <span>Enter</span>
                <span>to send</span>
              </div>
              <div className="flex items-center gap-1.5">
                <Command className="size-3" />
                <span>Shift+Enter</span>
                <span>newline</span>
              </div>
              <div className="flex items-center gap-1.5">
                <Command className="size-3" />
                <span>Esc</span>
                <span>close preview drawer</span>
              </div>
            </div>
          </div>
        ) : (
          <AnimatePresence initial={false}>
            {messages.map((msg) => (
              <motion.div
                key={msg.id}
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.18 }}
                className={`flex gap-3 max-w-[85%] ${
                  msg.role === "user" ? "ml-auto flex-row-reverse" : "mr-auto"
                }`}
              >
                <div className="flex flex-col gap-1.5 w-full overflow-hidden">
                  <div
                    className={`flex items-center gap-2 text-[10px] text-[#888888] select-none ${
                      msg.role === "user" ? "justify-end" : "justify-start"
                    }`}
                  >
                    <span className="font-bold tracking-wider uppercase text-[9px]">
                      {msg.role === "user" ? "USER" : "AGENT"}
                    </span>
                    {msg.intent && (
                      <Badge
                        variant="secondary"
                        className="bg-[#111111] border-[#262626] text-[#00FF88] font-mono py-0 text-[9px]"
                      >
                        {msg.intent}
                      </Badge>
                    )}
                  </div>

                  <div
                    className={`p-4 rounded-xl text-xs sm:text-sm leading-relaxed border ${
                      msg.role === "user"
                        ? "bg-[#111111] border-[#262626] text-[#E5E5E5]"
                        : "bg-[#161616] border-[#262626] text-[#E5E5E5] relative shadow-lg shadow-black/10"
                    } overflow-hidden break-words`}
                  >
                    {msg.role === "assistant" && (
                      <div className="absolute top-0 left-0 w-1 h-full bg-[#00FF88] rounded-l-xl" />
                    )}
                    
                    <ReactMarkdown
                      remarkPlugins={[remarkGfm]}
                      components={{
                        blockquote({ children }) {
                          return (
                            <blockquote className="border-l-2 border-[#00CC6A] bg-[#111111]/50 pl-3 py-1 my-2 text-xs italic text-[#888888]">
                              {children}
                            </blockquote>
                          );
                        },
                        table({ children }) {
                          return (
                            <div className="overflow-x-auto my-3 border border-[#262626] rounded-lg">
                              <table className="w-full text-xs text-left border-collapse">
                                {children}
                              </table>
                            </div>
                          );
                        },
                        thead({ children }) {
                          return <thead className="bg-[#111111] border-b border-[#262626] text-[#888888] font-bold">{children}</thead>;
                        },
                        th({ children }) {
                          return <th className="px-3 py-2 border-r border-[#262626] last:border-r-0">{children}</th>;
                        },
                        td({ children }) {
                          return <td className="px-3 py-2 border-r border-b border-[#262626] last:border-r-0">{children}</td>;
                        },
                        ul({ children }) {
                          return <ul className="list-disc pl-5 my-2 space-y-1">{children}</ul>;
                        },
                        ol({ children }) {
                          return <ol className="list-decimal pl-5 my-2 space-y-1">{children}</ol>;
                        },
                        a({ children, href }) {
                          return (
                            <a href={href} target="_blank" rel="noopener noreferrer" className="text-[#00FF88] hover:underline font-medium">
                              {children}
                            </a>
                          );
                        },
                        code({ node, className, children, ...props }) {
                          const match = /language-(\w+)/.exec(className || "");
                          const codeString = String(children).replace(/\n$/, "");
                          const isInline = !match && !codeString.includes("\n");

                          if (isInline) {
                            return (
                              <code className="bg-[#0F1115] text-[#00FF88] px-1.5 py-0.5 rounded text-xs font-mono border border-[#262626] break-all">
                                {children}
                              </code>
                            );
                          }

                          const lineCount = codeString.split("\n").length;
                          const isLongCode = lineCount > 30;

                          const codeView = (
                            <SyntaxHighlighter
                              style={atomDark}
                              language={match ? match[1] : "javascript"}
                              PreTag="div"
                              customStyle={{
                                background: "transparent",
                                margin: 0,
                                padding: 0,
                                fontSize: "0.78rem",
                                fontFamily: "var(--font-mono, monospace)",
                              }}
                              codeTagProps={{
                                style: {
                                  fontFamily: "var(--font-mono, monospace)",
                                },
                              }}
                              {...(props as any)}
                            >
                              {codeString}
                            </SyntaxHighlighter>
                          );

                          return (
                            <div className="relative group/code rounded-lg overflow-hidden border border-[#262626] my-3 bg-[#0F1115] select-text">
                              <div className="flex items-center justify-between px-3 py-1.5 bg-[#161616] text-[10px] text-[#888888] font-mono border-b border-[#262626] select-none">
                                <div className="flex items-center gap-1.5">
                                  <MessageSquareCode className="size-3.5 text-[#00FF88]" />
                                  <span>{match ? match[1].toUpperCase() : "CODE"}</span>
                                  {isLongCode && <span>({lineCount} lines)</span>}
                                </div>
                                <CopyCodeButton code={codeString} />
                              </div>
                              <div className={`p-3 overflow-x-auto ${isLongCode ? "max-h-96 overflow-y-auto" : ""}`}>
                                {codeView}
                              </div>
                            </div>
                          );
                        },
                      }}
                    >
                      {msg.content}
                    </ReactMarkdown>

                    {/* Blinking block cursor during streaming */}
                    {msg.isStreaming && (
                      <span className="inline-block text-[#00FF88] animate-pulse ml-0.5 select-none font-bold align-middle">
                        ▋
                      </span>
                    )}
                  </div>
                </div>
              </motion.div>
            ))}
          </AnimatePresence>
        )}

        {/* Typing indicator */}
        {isStreaming && messages.length > 0 && messages[messages.length - 1].role === "user" && (
          <div className="flex mr-auto gap-3 max-w-[85%] animate-pulse">
            <div className="flex flex-col gap-1.5">
              <span className="text-[10px] text-[#888888] font-bold uppercase tracking-wider select-none">
                AGENT
              </span>
              <div className="p-4 rounded-xl text-sm bg-[#161616] border border-[#262626] text-[#888888] flex items-center gap-1">
                <span className="h-1.5 w-1.5 bg-[#00FF88] rounded-full animate-bounce delay-0" />
                <span className="h-1.5 w-1.5 bg-[#00FF88] rounded-full animate-bounce [animation-delay:0.2s]" />
                <span className="h-1.5 w-1.5 bg-[#00FF88] rounded-full animate-bounce [animation-delay:0.4s]" />
              </div>
            </div>
          </div>
        )}
        <div ref={messagesEndRef} />
      </div>

      {/* Input box bottom */}
      <div className="p-4 bg-[#0A0A0A] border-t border-[#262626] shrink-0 select-none relative">
        {/* Stop Generation Button */}
        {isStreaming && (
          <div className="absolute -top-12 left-1/2 -translate-x-1/2 z-10">
            <Button
              onClick={onStopGeneration}
              variant="outline"
              size="sm"
              className="h-8 bg-[#161616] border-[#262626] text-[#E5E5E5] hover:bg-[#1c1c1c] hover:text-[#FF5F5F] hover:border-[#FF5F5F]/50 text-[10px] font-mono transition-colors shadow-lg"
            >
              <Square className="size-3 mr-1.5 fill-current" /> Stop Generation
            </Button>
          </div>
        )}
        
        <div className="max-w-4xl mx-auto relative bg-[#111111] border border-[#262626] rounded-xl focus-within:border-[#00FF88] p-1.5 transition-all shadow-xl shadow-black/20">
          <Textarea
            ref={textareaRef}
            rows={1}
            placeholder={
              selectedRepoId
                ? "Ask anything about your codebase..."
                : "Select a repository in the left panel to start chatting..."
            }
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={handleKeyDown}
            disabled={!selectedRepoId || isStreaming}
            className="w-full bg-transparent border-0 ring-0 focus-visible:ring-0 focus-visible:ring-offset-0 text-sm resize-none py-2 px-3 text-[#E5E5E5] placeholder-[#888888] min-h-[38px] max-h-[180px]"
          />
          
          <div className="flex items-center justify-between px-3 pb-1.5 pt-1">
            <div className="flex items-center gap-1.5 text-[9px] text-[#888888] font-mono">
              <span className="flex items-center gap-0.5 rounded px-1.5 py-0.5 bg-[#0A0A0A] border border-[#262626]">
                Enter
              </span>
              <span>to send</span>
              <span className="flex items-center gap-0.5 rounded px-1.5 py-0.5 bg-[#0A0A0A] border border-[#262626] ml-2">
                Shift + Enter
              </span>
              <span>for newline</span>
            </div>

            <Button
              size="icon"
              onClick={() => handleSend()}
              disabled={!input.trim() || isStreaming || !selectedRepoId}
              className="size-7 bg-[#161616] hover:bg-[#00FF88] text-[#00FF88] hover:text-[#0A0A0A] border border-[#262626] rounded-lg transition-colors shrink-0"
            >
              <Send className="size-3.5" />
            </Button>
          </div>
        </div>
        {!selectedRepoId && (
          <div className="flex items-center justify-center gap-1.5 text-xs text-[#FF5F5F] mt-2 text-center">
            <Info className="size-3.5" />
            <span>Select or ingest a workspace index to interact with the CodeMind agent.</span>
          </div>
        )}
      </div>
    </div>
  );
}
