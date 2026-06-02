import { useState, useEffect } from "react";
import { Folder, FolderOpen, FileCode, ChevronRight } from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import type { TreeNode } from "../../types";

const expandedFoldersCache = new Set<string>();

interface FileTreeProps {
  nodes: TreeNode[];
  onFileClick: (path: string) => void;
  activeFilePath?: string | null;
}

function FileTreeNode({
  node,
  onFileClick,
  level = 0,
  activeFilePath,
}: {
  node: TreeNode;
  onFileClick: (path: string) => void;
  level?: number;
  activeFilePath?: string | null;
}) {
  const [isExpanded, setIsExpanded] = useState(() => expandedFoldersCache.has(node.path));
  const paddingLeft = level * 12 + 8; // in pixels

  useEffect(() => {
    if (isExpanded) {
      expandedFoldersCache.add(node.path);
    } else {
      expandedFoldersCache.delete(node.path);
    }
  }, [isExpanded, node.path]);

  if (node.isFolder) {
    return (
      <div className="select-none">
        <button
          onClick={() => setIsExpanded(!isExpanded)}
          style={{ paddingLeft: `${paddingLeft}px` }}
          className="w-full flex items-center gap-1.5 py-1 text-[11px] text-[#888888] hover:text-[#00FF88] hover:bg-[#161616]/40 transition-all font-mono text-left outline-none"
        >
          <ChevronRight
            className={`size-3 text-[#888888] transition-transform duration-150 shrink-0 ${
              isExpanded ? "rotate-90 text-[#00FF88]" : ""
            }`}
          />
          {isExpanded ? (
            <FolderOpen className="size-3.5 text-[#00CC6A] shrink-0" />
          ) : (
            <Folder className="size-3.5 text-[#888888] shrink-0" />
          )}
          <span className="truncate font-medium">{node.name}</span>
        </button>

        <AnimatePresence initial={false}>
          {isExpanded && node.children && (
            <motion.div
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: "auto", opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              transition={{ duration: 0.15, ease: "easeInOut" }}
              className="overflow-hidden"
            >
              {node.children.map((child, idx) => (
                <FileTreeNode
                  key={idx}
                  node={child}
                  onFileClick={onFileClick}
                  level={level + 1}
                  activeFilePath={activeFilePath}
                />
              ))}
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    );
  }

  const isActive = activeFilePath === node.path;

  return (
    <button
      onClick={() => onFileClick(node.path)}
      style={{ paddingLeft: `${paddingLeft + 16}px` }}
      className={`w-full flex items-center gap-1.5 py-1 text-[11px] transition-all font-mono text-left outline-none border-l-2 ${
        isActive 
          ? "text-[#00FF88] bg-[#00FF88]/10 font-bold border-[#00FF88]" 
          : "text-[#E5E5E5] hover:text-[#00FF88] hover:bg-[#161616]/40 border-transparent"
      }`}
    >
      <FileCode className={`size-3.5 shrink-0 ${isActive ? "text-[#00FF88]" : "text-[#888888]"}`} />
      <span className="truncate">{node.name}</span>
    </button>
  );
}

export function FileTree({ nodes, onFileClick, activeFilePath }: FileTreeProps) {
  if (nodes.length === 0) {
    return (
      <div className="px-4 py-3 text-center text-xs text-[#888888] italic font-mono select-none">
        No files in this repository index.
      </div>
    );
  }

  return (
    <div className="py-1">
      {nodes.map((node, idx) => (
        <FileTreeNode key={idx} node={node} onFileClick={onFileClick} activeFilePath={activeFilePath} />
      ))}
    </div>
  );
}
