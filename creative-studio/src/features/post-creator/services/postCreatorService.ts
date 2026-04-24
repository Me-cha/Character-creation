import {
  postCreatorApi,
  type PostCreatorChatSessionResponse,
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

class PostCreatorService {
  async createSession(
    characterId?: string,
  ): Promise<PostCreatorChatSessionResponse> {
    return postCreatorApi.createChatSession({ characterId });
  }

  async sendMessage(
    sessionId: string,
    content: string,
  ): Promise<PostCreatorChatSessionResponse> {
    return postCreatorApi.sendChatMessage(sessionId, { content });
  }

  async confirmSession(
    sessionId: string,
  ): Promise<PostCreatorChatSessionResponse> {
    return postCreatorApi.confirmChatSession(sessionId, {});
  }

  streamUrl(sessionId: string): string {
    return postCreatorApi.streamUrl(sessionId);
  }

  subscribeToSession(
    sessionId: string,
    handlers: SessionStreamHandlers,
  ): () => void {
    const source = new EventSource(this.streamUrl(sessionId));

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
      source.close();
    });

    source.addEventListener("error", (event) => {
      source.close();
      handlers.onError(parseStreamError(event));
    });

    return () => {
      source.close();
    };
  }
}

export const postCreatorService = new PostCreatorService();
