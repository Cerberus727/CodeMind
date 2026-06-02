export interface HealthStatus {
  status: string;
  ollama: boolean;
  ollama_url: string;
  available_models: string[];
  required_models: string[];
}

export interface IngestionStatus {
  status: "queued" | "resolving" | "chunking" | "embedding" | "done" | "error";
  processed: number;
  total: number;
  files_total: number;
  files_failed: number;
  elapsed_sec: number | null;
  error: string | null;
}

export interface RepoStats {
  repo_id: string;
  chunk_count: number;
}

export interface Citation {
  file: string;
  start_line: number;
  end_line: number;
  symbol_name: string;
  score: number;
  language: string;
  content?: string;
}

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  intent?: string;
  citations?: Citation[];
  isStreaming?: boolean;
}

export interface ChatRequest {
  query: string;
  repo_id: string;
}

export interface TreeNode {
  name: string;
  path: string;
  isFolder: boolean;
  children?: TreeNode[];
}

export interface ChatSession {
  id: string;
  repoId: string;
  title: string;
  messages: ChatMessage[];
  updatedAt: number;
}
