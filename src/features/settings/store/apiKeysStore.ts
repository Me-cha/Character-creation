/**
 * Global API key store, shared across Image Studio and Video Studio.
 * Persisted to localStorage so keys survive page reloads. Keys are optional —
 * if absent, the backend falls back to its own environment configuration.
 */
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

interface ApiKeysState {
  keys: Record<string, string>;
  setKey: (providerId: string, value: string) => void;
  clearKey: (providerId: string) => void;
}

export const useApiKeysStore = create<ApiKeysState>()(
  persist(
    (set) => ({
      keys: {},
      setKey: (providerId, value) =>
        set((state) => ({ keys: { ...state.keys, [providerId]: value } })),
      clearKey: (providerId) =>
        set((state) => {
          const next = { ...state.keys };
          delete next[providerId];
          return { keys: next };
        }),
    }),
    {
      name: "persona-studio:api-keys",
      storage: createJSONStorage(() => localStorage),
    },
  ),
);

export function getApiKey(providerId: string): string | undefined {
  const value = useApiKeysStore.getState().keys[providerId]?.trim();
  return value || undefined;
}
