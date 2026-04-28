import {
  postCreatorApi,
  type PostAgentEvent,
  type PostAgentRunRequest,
  type PostAgentRunResponse,
  type PostCreatorChatSessionResponse,
  type PostCreatorChatSessionSummary,
} from "../../../api/postCreator.ts";

type SessionStreamHandlers = {
  onUpdate: (session: PostCreatorChatSessionResponse) => void;
  onDone: (session: PostCreatorChatSessionResponse) => void;
  onError: (message: string) => void;
};

function parseSessionEvent(
  event: Event,
): PostCreatorChatSessionResponse | null {
  if (!(event instanceof MessageEvent) || typeof event.data !== "string") {
    return null;
  }
  try {
    return JSON.parse(event.data) as PostCreatorChatSessionResponse;
  } catch {
    return null;
  }
}

function parseStreamError(event: Event): string {
  if (event instanceof MessageEvent && typeof event.data === "string") {
    const message = event.data.trim();
    if (message) {
      return message;
    }
  }
  return "The workflow stream disconnected before completion.";
}

function isTerminalAgentEvent(event: PostAgentEvent): boolean {
  if (
    event.type === "final" ||
    event.type === "error" ||
    event.type === "ask_user"
  ) {
    return true;
  }

  return (
    event.type === "status" &&
    (event.status === "completed" ||
      event.status === "failed" ||
      event.status === "canceled" ||
      event.status === "awaiting_user")
  );
}

class PostCreatorService {
  async createSession(
    characterId?: string,
  ): Promise<PostCreatorChatSessionResponse> {
    return postCreatorApi.createChatSession({ characterId });
  }

  async listSessions(
    characterId?: string,
  ): Promise<PostCreatorChatSessionSummary[]> {
    return postCreatorApi.listChatSessions(characterId);
  }

  async getSession(sessionId: string): Promise<PostCreatorChatSessionResponse> {
    return postCreatorApi.getChatSession(sessionId);
  }

  async deleteSession(sessionId: string): Promise<void> {
    await postCreatorApi.deleteChatSession(sessionId);
  }

  async deleteAllSessionsExceptLatest(): Promise<number> {
    const res = await postCreatorApi.deleteAllChatSessionsExceptLatest();
    return res.deleted;
  }

  async sendMessage(
    sessionId: string,
    content: string,
    llmModelId?: string,
  ): Promise<PostCreatorChatSessionResponse> {
    return postCreatorApi.sendChatMessage(sessionId, { content, llmModelId });
  }

  async confirmSession(
    sessionId: string,
    payload: { llmModelId?: string } = {},
  ): Promise<PostCreatorChatSessionResponse> {
    return postCreatorApi.confirmChatSession(sessionId, payload);
  }

  streamUrl(sessionId: string): string {
    return postCreatorApi.streamUrl(sessionId);
  }

  subscribeToSession(
    sessionId: string,
    handlers: SessionStreamHandlers,
  ): () => void {
    const source = new EventSource(this.streamUrl(sessionId));
    let closed = false;

    const close = () => {
      if (closed) {
        return;
      }
      closed = true;
      source.close();
    };

    source.addEventListener("update", (event) => {
      const session = parseSessionEvent(event);
      if (session) {
        handlers.onUpdate(session);
      }
    });

    source.addEventListener("done", (event) => {
      const session = parseSessionEvent(event);
      if (session) {
        handlers.onDone(session);
      }
      close();
    });

    source.addEventListener("error", (event) => {
      if (closed) {
        return;
      }
      close();
      handlers.onError(parseStreamError(event));
    });

    return () => {
      close();
    };
  }

  async startAgentRun(
    sessionId: string,
    payload: PostAgentRunRequest,
  ): Promise<PostAgentRunResponse> {
    return postCreatorApi.startAgentRun(sessionId, payload);
  }

  async getAgentRun(runId: string): Promise<PostAgentRunResponse> {
    return postCreatorApi.getAgentRun(runId);
  }

  async cancelAgentRun(runId: string): Promise<PostAgentRunResponse> {
    return postCreatorApi.cancelAgentRun(runId);
  }

  async resumeAgentRun(
    runId: string,
    reply: string,
  ): Promise<PostAgentRunResponse> {
    return postCreatorApi.resumeAgentRun(runId, { reply });
  }

  async regenerateAgentStep(
    runId: string,
    stepId: string,
  ): Promise<PostAgentRunResponse> {
    return postCreatorApi.regenerateAgentStep(runId, stepId);
  }

  subscribeToAgentRun(
    runId: string,
    handlers: {
      onEvent: (event: PostAgentEvent) => void;
      onError: (message: string) => void;
      onClose?: () => void;
    },
  ): () => void {
    const source = new EventSource(postCreatorApi.agentRunStreamUrl(runId));
    let closed = false;

    const close = (notify = true) => {
      if (closed) {
        return;
      }
      closed = true;
      source.close();
      if (notify) {
        handlers.onClose?.();
      }
    };

    source.addEventListener("agent_event", (event) => {
      if (!(event instanceof MessageEvent) || typeof event.data !== "string") {
        return;
      }
      try {
        const payload = JSON.parse(event.data) as PostAgentEvent;
        handlers.onEvent(payload);
        if (isTerminalAgentEvent(payload)) {
          close();
        }
      } catch {
        // ignore malformed payloads
      }
    });
    source.addEventListener("error", (event) => {
      if (closed) {
        return;
      }
      closed = true;
      source.close();
      handlers.onError(parseStreamError(event));
      handlers.onClose?.();
    });
    return () => {
      close(false);
    };
  }
}

export const postCreatorService = new PostCreatorService();
