import {
  postCreatorApi,
  type PostCreatorChatSessionResponse,
} from "../../../api/postCreator.ts";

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
    apiKeyOverride?: string,
  ): Promise<PostCreatorChatSessionResponse> {
    return postCreatorApi.confirmChatSession(sessionId, { apiKeyOverride });
  }

  streamUrl(sessionId: string): string {
    return postCreatorApi.streamUrl(sessionId);
  }
}

export const postCreatorService = new PostCreatorService();
