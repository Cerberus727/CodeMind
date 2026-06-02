import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "../services/api";

export function useHealth() {
  return useQuery({
    queryKey: ["health"],
    queryFn: () => api.health(),
    refetchInterval: 10000, // poll every 10s
    retry: 2,
  });
}

export function useRepos() {
  return useQuery({
    queryKey: ["repos"],
    queryFn: () => api.getRepos(),
  });
}

export function useRepoStats(repoId: string | null) {
  return useQuery({
    queryKey: ["repoStats", repoId],
    queryFn: () => api.getRepoStats(repoId!),
    enabled: !!repoId,
  });
}

export function useRepoFiles(repoId: string | null) {
  return useQuery({
    queryKey: ["repoFiles", repoId],
    queryFn: () => api.getRepoFiles(repoId!),
    enabled: !!repoId,
  });
}

export function useIngestionStatus(repoId: string | null, enabled: boolean) {
  return useQuery({
    queryKey: ["ingestionStatus", repoId],
    queryFn: () => api.getIngestionStatus(repoId!),
    enabled: !!repoId && enabled,
    refetchInterval: (query) => {
      const data = query.state.data;
      if (data && (data.status === "done" || data.status === "error")) {
        return false; // Stop polling
      }
      return 1500; // Poll every 1.5 seconds during active ingestion
    },
  });
}

export function useDeleteRepo() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (repoId: string) => api.deleteRepo(repoId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["repos"] });
    },
  });
}

export function useIngestRepo() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ source, repoId }: { source: string; repoId?: string }) =>
      api.ingestRepo(source, repoId),
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ["repos"] });
      queryClient.invalidateQueries({ queryKey: ["ingestionStatus", data.repo_id] });
    },
  });
}
