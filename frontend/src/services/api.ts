import axios from "axios";
import type { HealthStatus, IngestionStatus, RepoStats } from "../types";

export const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || "http://localhost:8000";

const client = axios.create({
  baseURL: API_BASE_URL,
  headers: {
    "Content-Type": "application/json",
  },
});

export const api = {
  // Health & connectivity
  async health(): Promise<HealthStatus> {
    const res = await client.get<HealthStatus>("/health");
    return res.data;
  },

  // Repository management
  async getRepos(): Promise<string[]> {
    const res = await client.get<{ repos: string[] }>("/repos");
    return res.data.repos;
  },

  async getRepoStats(repoId: string): Promise<RepoStats> {
    const res = await client.get<RepoStats>(`/repos/${repoId}`);
    return res.data;
  },

  async deleteRepo(repoId: string): Promise<{ deleted: string }> {
    const res = await client.delete<{ deleted: string }>(`/repos/${repoId}`);
    return res.data;
  },

  async ingestRepo(source: string, repoId?: string): Promise<{ repo_id: string; status: string }> {
    const res = await client.post<{ repo_id: string; status: string }>("/ingest", {
      source,
      repo_id: repoId || undefined,
    });
    return res.data;
  },

  async getIngestionStatus(repoId: string): Promise<IngestionStatus> {
    const res = await client.get<IngestionStatus>(`/ingest/${repoId}/status`);
    return res.data;
  },

  async getRepoFiles(repoId: string): Promise<string[]> {
    const res = await client.get<{ files: string[] }>(`/repos/${repoId}/files`);
    return res.data.files;
  },

  async getRepoFile(repoId: string, path: string): Promise<string> {
    const res = await client.get<{ content: string }>(`/repos/${repoId}/file`, {
      params: { path },
    });
    return res.data.content;
  },

  // Streaming chat SSE handler
  async streamChat(
    query: string,
    repoId: string,
    onEvent: (event: { type: string; data: any }) => void,
    signal?: AbortSignal
  ): Promise<void> {
    const response = await fetch(`${API_BASE_URL}/chat`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ query, repo_id: repoId }),
      signal,
    });

    if (!response.ok) {
      throw new Error(`Chat stream failed with status ${response.status}`);
    }

    const reader = response.body?.getReader();
    if (!reader) {
      throw new Error("No readable stream in response body");
    }

    const decoder = new TextDecoder();
    let buffer = "";

    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const parts = buffer.split("\n\n");
        buffer = parts.pop() || "";

        for (const part of parts) {
          const lines = part.split("\n");
          for (const line of lines) {
            if (line.startsWith("data: ")) {
              const jsonStr = line.slice(6).trim();
              if (jsonStr) {
                try {
                  const event = JSON.parse(jsonStr);
                  onEvent(event);
                } catch (e) {
                  console.error("Failed to parse SSE line:", jsonStr, e);
                }
              }
            }
          }
        }
      }
    } finally {
      reader.releaseLock();
    }
  },
};
