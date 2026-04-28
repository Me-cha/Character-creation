import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { listActiveGenerationJobs } from "../../../api/generate.ts";
import type { GenerationJob } from "../../../api/generate.ts";

/**
 * Polls the backend for queued / running generations. Survives page refresh
 * since the backend is the source of truth. When an active job disappears
 * (succeeded/failed), we invalidate the history query so the new artifact
 * shows up without a manual refresh.
 */
export function useActiveGenerationJobs(
  serviceMode: "image" | "video" | "audio" | "speech",
) {
  const queryClient = useQueryClient();
  const query = useQuery<GenerationJob[]>({
    queryKey: ["generate", "jobs", "active", serviceMode],
    queryFn: () => listActiveGenerationJobs(),
    refetchInterval: 2500,
    refetchIntervalInBackground: true,
    staleTime: 1000,
    select: (jobs) => jobs.filter((j) => j.service === serviceMode),
  });

  const previousIds = useRef<Set<string>>(new Set());
  useEffect(() => {
    const current = new Set((query.data ?? []).map((j) => j.id));
    const finished = [...previousIds.current].filter((id) => !current.has(id));
    if (finished.length > 0) {
      queryClient.invalidateQueries({ queryKey: ["history"] });
    }
    previousIds.current = current;
  }, [query.data, queryClient]);

  return query;
}
