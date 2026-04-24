import {
  postCreatorApi,
  type PostCreatorPlanRequest,
  type PostCreatorPlanResponse,
} from "../../../api/postCreator.ts";

export interface PostCreatorRequest extends Omit<
  PostCreatorPlanRequest,
  "apiKeyOverride"
> {
  apiKey?: string;
}

class PostCreatorService {
  async planPost(
    request: PostCreatorRequest,
  ): Promise<PostCreatorPlanResponse> {
    return postCreatorApi.plan({
      ...request,
      apiKeyOverride: request.apiKey,
    });
  }
}

export const postCreatorService = new PostCreatorService();
