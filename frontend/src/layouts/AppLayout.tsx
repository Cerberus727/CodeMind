import { useState } from "react";
import { Menu, Layers, MessageSquare, PanelRightClose, PanelRight, Server, CheckCircle2, Monitor } from "lucide-react";
import { Button } from "@/components/ui/button";

interface AppLayoutProps {
  children: React.ReactNode;
  sidebarContent: React.ReactNode;
  contextContent: React.ReactNode;
  ollamaOk: boolean;
  apiConnected: boolean;
}

export function AppLayout({
  children,
  sidebarContent,
  contextContent,
  ollamaOk,
  apiConnected,
}: AppLayoutProps) {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [contextOpen, setContextOpen] = useState(true);
  const [activeMobileTab, setActiveMobileTab] = useState<"chat" | "repos" | "context">("chat");

  return (
    <div className="flex flex-col h-screen w-screen bg-[#0A0A0A] text-[#E5E5E5] overflow-hidden font-sans select-none">
      {/* Top Bar */}
      <header className="flex items-center justify-between px-4 h-12 border-b border-[#262626] bg-[#111111] z-20 shrink-0">
        <div className="flex items-center gap-3">
          <Button
            variant="ghost"
            size="icon"
            className="md:hidden text-[#888888] hover:text-[#00FF88]"
            onClick={() => setSidebarOpen(true)}
          >
            <Menu className="size-5" />
          </Button>
          <div className="flex items-center gap-2">
            <span className="text-[#00FF88] font-bold text-sm tracking-wider uppercase">CodeMind</span>
            <div className="h-3 w-px bg-[#262626]"></div>
            <span className="text-xs font-semibold text-[#E5E5E5] tracking-tight">AI Code Consultant</span>
          </div>
        </div>

        {/* System Status */}
        <div className="flex items-center gap-4 text-xs">
          {/* API Status */}
          <div className="flex items-center gap-1.5 px-2 py-1 rounded bg-[#161616] border border-[#262626]">
            <Server className={`size-3.5 ${apiConnected ? "text-[#00FF88]" : "text-[#FF5F5F]"}`} />
            <span className="hidden sm:inline text-[#888888]">API:</span>
            <span className={apiConnected ? "text-[#00FF88] font-medium" : "text-[#FF5F5F] font-medium"}>
              {apiConnected ? "Connected" : "Disconnected"}
            </span>
          </div>

          {/* Ollama Status */}
          <div className="flex items-center gap-1.5 px-2 py-1 rounded bg-[#161616] border border-[#262626]">
            <CheckCircle2 className={`size-3.5 ${ollamaOk ? "text-[#00FF88]" : "text-[#FF5F5F]"}`} />
            <span className="hidden sm:inline text-[#888888]">Ollama:</span>
            <span className={ollamaOk ? "text-[#00FF88] font-medium" : "text-[#FF5F5F] font-medium"}>
              {ollamaOk ? "Online" : "Offline"}
            </span>
          </div>

          {/* Theme Status */}
          <div className="hidden md:flex items-center gap-1.5 px-2 py-1 rounded bg-[#161616] border border-[#262626] text-[#888888]">
            <Monitor className="size-3.5 text-[#00FF88]" />
            <span>Theme:</span>
            <span className="text-[#00FF88] font-medium">Dark Mode Only</span>
          </div>

          {/* Context toggle helper */}
          <Button
            variant="ghost"
            size="icon"
            className="hidden md:flex text-[#888888] hover:text-[#00FF88]"
            onClick={() => setContextOpen(!contextOpen)}
          >
            {contextOpen ? <PanelRightClose className="size-4" /> : <PanelRight className="size-4" />}
          </Button>
        </div>
      </header>

      {/* Main Grid View */}
      <div className="flex flex-1 overflow-hidden relative">
        {/* Desktop Left Sidebar (20%) */}
        <aside className="hidden md:block w-[20%] min-w-[240px] max-w-[320px] bg-[#111111] border-r border-[#262626] h-full overflow-hidden shrink-0">
          {sidebarContent}
        </aside>

        {/* Mobile Left Sidebar Overlay Drawer */}
        {sidebarOpen && (
          <div className="fixed inset-0 z-50 flex md:hidden">
            <div className="fixed inset-0 bg-black/60 backdrop-blur-sm" onClick={() => setSidebarOpen(false)} />
            <div className="relative flex flex-col w-[280px] h-full bg-[#111111] border-r border-[#262626] animate-in slide-in-from-left duration-200">
              <div className="flex items-center justify-between p-4 border-b border-[#262626]">
                <span className="font-semibold text-[#E5E5E5]">Navigation</span>
                <Button variant="ghost" size="sm" onClick={() => setSidebarOpen(false)} className="text-[#888888]">
                  Close
                </Button>
              </div>
              <div className="flex-1 overflow-y-auto">
                {sidebarContent}
              </div>
            </div>
          </div>
        )}

        {/* Center Main Chat Area */}
        <main className="flex-1 flex flex-col h-full bg-[#0A0A0A] overflow-hidden relative">
          {/* Mobile view only: Tab selector */}
          <div className="flex md:hidden border-b border-[#262626] bg-[#111111]">
            <button
              onClick={() => setActiveMobileTab("chat")}
              className={`flex-1 py-2 text-xs font-semibold flex items-center justify-center gap-1.5 border-b-2 ${
                activeMobileTab === "chat" ? "border-[#00FF88] text-[#00FF88]" : "border-transparent text-[#888888]"
              }`}
            >
              <MessageSquare className="size-3.5" />
              Chat
            </button>
            <button
              onClick={() => setActiveMobileTab("repos")}
              className={`flex-1 py-2 text-xs font-semibold flex items-center justify-center gap-1.5 border-b-2 ${
                activeMobileTab === "repos" ? "border-[#00FF88] text-[#00FF88]" : "border-transparent text-[#888888]"
              }`}
            >
              <Layers className="size-3.5" />
              Repos
            </button>
            <button
              onClick={() => setActiveMobileTab("context")}
              className={`flex-1 py-2 text-xs font-semibold flex items-center justify-center gap-1.5 border-b-2 ${
                activeMobileTab === "context" ? "border-[#00FF88] text-[#00FF88]" : "border-transparent text-[#888888]"
              }`}
            >
              <PanelRight className="size-3.5" />
              Context
            </button>
          </div>

          {/* Component display switching in mobile vs desktop */}
          <div className="flex-1 flex overflow-hidden">
            {/* Desktop views */}
            <div className="md:flex md:flex-1 md:overflow-hidden relative">
              <div className={`flex-1 h-full flex flex-col ${activeMobileTab === "chat" ? "block" : "hidden md:flex"}`}>
                {children}
              </div>
              <div className={`md:hidden h-full border-b border-[#262626] md:border-b-0 ${
                activeMobileTab === "repos" ? "block w-full" : "hidden"
              }`}>
                {sidebarContent}
              </div>
            </div>
          </div>
        </main>

        {/* Desktop Right Context Panel (25%) */}
        {contextOpen && (
          <aside className="hidden md:block w-[25%] min-w-[280px] max-w-[400px] bg-[#111111] border-l border-[#262626] h-full overflow-hidden shrink-0">
            {contextContent}
          </aside>
        )}

        {/* Mobile View context active block overlay */}
        {activeMobileTab === "context" && (
          <aside className="block md:hidden absolute inset-0 top-9 z-10 w-full bg-[#111111] h-[calc(100%-2.25rem)] overflow-hidden">
            {contextContent}
          </aside>
        )}
      </div>
    </div>
  );
}
