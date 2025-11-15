// src/types/api.ts
import type { PostDoc } from './post';
import type { CommentDoc, NewCommentPayload } from './comment';

/** Generic API response envelopes */
export interface ApiSuccessResponse<T> {
  success: true;
  data: T;
}
export interface ApiErrorResponse {
  success: false;
  message: string;
  error?: unknown;
}
export type ApiResponse<T> = ApiSuccessResponse<T> | ApiErrorResponse;

/** Optional helper when an endpoint returns pages/cursors */
export interface ApiPaginatedResponse<T> extends ApiSuccessResponse<T> {
  nextCursor?: string | null;
}

/** Handy alias for “no body” requests */
export type EmptyBody = Record<string, never>;

/** Requests */

// Comments: body carries only comment payload; author inferred from auth.
// postId should come from the URL (e.g., /api/posts/:postId/comments)
export type AddCommentRequestBody = NewCommentPayload;

/** Only allow fields your API supports updating */
export type UpdatePostRequestBody = Partial<
  Pick<PostDoc, 'content' | 'imageUrl' | 'location' | 'tags'>
>;

/** Like routes use auth token; no body required */
export type LikePostRequestBody = EmptyBody;
export type LikeCommentRequestBody = EmptyBody;

/** Create post: client sends content & optional fields;
 * server attaches authorId and denormalized author snapshot.
 */
export interface CreatePostRequestBody {
  content: string;
  tags?: string[];
  imageUrl?: string | null;
  location?: string | null;
  wallSlug?: string | null;
}

/** Responses */

// Get comments for a post (optionally paginated)
export interface GetCommentsResponseData {
  comments: CommentDoc[];
}
export type GetCommentsResponse = ApiPaginatedResponse<GetCommentsResponseData>;

/** Standardized like responses (post/comment) */
export interface LikeResponseData {
  viewerHasLiked: boolean;
  likesCount: number;
}
export type LikePostResponseData = LikeResponseData;
export type LikeCommentResponseData = LikeResponseData;

/** Small helper type guards */
export function isApiError<T>(res: ApiResponse<T>): res is ApiErrorResponse {
  return res.success === false;
}
export function isApiSuccess<T>(res: ApiResponse<T>): res is ApiSuccessResponse<T> {
  return res.success === true;
}
