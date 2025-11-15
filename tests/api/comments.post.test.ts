/** @jest-environment node */

import { POST } from '@/app/api/posts/[postId]/comments/route';

// ── Mocks ───────────────────────────────────────────────────────────

// 1) Mock Notification service – we assert this is called correctly
const createNotification = jest.fn(async () => 'notif-id-1');
jest.mock('@/services/notification-service', () => ({
  createNotification,
}));

// 2) Mock moderation (best-effort, should not throw)
jest.mock('@/services/content-service', () => ({
  moderateText: jest.fn(async () => undefined),
}));

// 3) Mock rate limiter (no-op)
jest.mock('@/lib/rate-limiter', () => () => ({
  check: jest.fn(async () => undefined),
}));

// 4) Minimal FieldValue used by the route (shape only)
jest.mock('firebase-admin/firestore', () => ({
  FieldValue: {
    serverTimestamp: () => ({ __ts: true }),
    increment: (n: number) => ({ __inc: n }),
  },
}));

// 5) Mock admin auth verify
const verifyIdToken = jest.fn(async () => ({ uid: 'replier-uid' }));
jest.mock('firebase-admin/auth', () => ({
  getAuth: () => ({ verifyIdToken }),
}));

// 6) Mock adminDb (just enough surface for this route)
type Doc = {
  id: string;
  _data?: any;
  get?: () => Promise<{ exists: boolean; data: () => any }>;
  collection?: (name: string) => any;
};

const makePostDoc = (postId: string): Doc => {
  const postRef: Doc = {
    id: postId,
    collection: (sub: string) => {
      if (sub !== 'comments') throw new Error('unexpected subcollection: ' + sub);
      return {
        doc: (id: string) => {
          // Parent comment exists in nested subcollection and belongs to `parentAuthor-uid`
          if (id === 'parent-comment-id') {
            return {
              id,
              get: async () => ({
                exists: true,
                data: () => ({ authorId: 'parentAuthor-uid', parentId: null }),
              }),
            };
          }
          // New comment will be written here; we don’t need get() on it in this route
          return { id };
        },
      };
    },
  };
  return postRef;
};

const runTransaction = async (fn: any) => {
  const postRef = makePostDoc('post-123');

  const tx = {
    get: async (ref: Doc) => {
      // Route calls tx.get(postRef) to read post owner
      if (ref === postRef) {
        return { exists: true, data: () => ({ authorId: 'postOwner-uid' }) };
      }
      throw new Error('tx.get unexpected ref');
    },
    set: jest.fn(),   // we don’t assert the writes here
    update: jest.fn(),
  };
  await fn(tx);
  return undefined;
};

const collection = (name: string) => {
  if (name === 'posts') {
    return {
      doc: (postId: string) => makePostDoc(postId),
    };
  }
  if (name === 'comments') {
    // legacy path (not taken for this test)
    return { doc: (_id: string) => ({ id: _id, get: async () => ({ exists: false }) }) };
  }
  if (name === 'users') {
    // used by notification-service when hydrating actor snapshot
    return {
      doc: (uid: string) => ({
        get: async () => ({
          exists: true,
          data: () => ({
            uid,
            name: uid === 'replier-uid' ? 'Replier R.' : 'User',
            handle: 'replier',
            avatarUrl: null,
            photoURL: null,
          }),
        }),
      }),
    };
  }
  throw new Error('unexpected collection: ' + name);
};

jest.mock('@/lib/firebase-admin', () => ({
  adminDb: { collection, runTransaction },
}));

// ── Helpers to build a NextRequest-like object ──────────────────────
function makeRequest(body: any, headers: Record<string, string> = {}) {
  // The route only calls `headers.get()` and `json()`
  const h = new Headers({ authorization: 'Bearer fake', ...headers });
  return {
    headers: h,
    json: async () => body,
  } as any;
}

// ── Tests ───────────────────────────────────────────────────────────

describe('POST /api/posts/[postId]/comments (reply)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('emits a comment_reply notification to the parent comment author', async () => {
    const req = makeRequest({
      text: 'This is a reply',
      parentId: 'parent-comment-id',
    });

    const res = await POST(req, { params: { postId: 'post-123' } as any });
    expect(res.status).toBe(201);

    const payload = await res.json();
    expect(payload?.success).toBe(true);
    expect(payload?.data?.id).toBeTruthy();

    // Assert notification call uses parent author as recipient
    expect(createNotification).toHaveBeenCalledTimes(1);
    const arg = (createNotification as jest.Mock).mock.calls[0][0];

    expect(arg).toMatchObject({
      recipientId: 'parentAuthor-uid',
      actorId: 'replier-uid',
      postId: 'post-123',
      commentId: 'parent-comment-id', // thread anchor for replies
      type: 'comment_reply',
      title: 'New reply to your comment',
    });

    // body should be trimmed/clamped by service; route passes full text
    expect(typeof arg.body === 'string' || arg.body === undefined).toBe(true);
  });

  it('emits a comment notification to post owner for top-level comment', async () => {
    const req = makeRequest({ text: 'Top-level comment' });

    const res = await POST(req, { params: { postId: 'post-123' } as any });
    expect(res.status).toBe(201);

    expect(createNotification).toHaveBeenCalledTimes(1);
    const arg = (createNotification as jest.Mock).mock.calls[0][0];

    expect(arg).toMatchObject({
      recipientId: 'postOwner-uid',
      actorId: 'replier-uid',
      postId: 'post-123',
      type: 'comment',
      title: 'New comment on your post',
    });
    // commentId will be the new comment’s id (set by route after write) — we don’t assert it here.
  });
});
