// tests/components/ActivityFeed.test.tsx
import { render, screen, act } from '@testing-library/react';
import { ActivityFeed } from '@/components/feed/ActivityFeed';

// Mock the post-service module
jest.mock('@/services/post-service', () => ({
  getPosts: jest.fn(() => Promise.resolve([
    { id: '1', author: { id: 'testuser1', name: 'testuser1', avatarUrl: '' }, content: 'This is a test post 1', createdAt: '2024-01-01T12:00:00Z', comments: [], likes: [], userAvatar: '', timestamp: new Date().toISOString() },
    { id: '2', author: { id: 'testuser2', name: 'testuser2', avatarUrl: '' }, content: 'This is a test post 2', createdAt: '2024-01-01T12:00:00Z', comments: [], likes: [], userAvatar: '', timestamp: new Date().toISOString() },
  ])),
}));

// Mock the next/navigation module
jest.mock('next/navigation', () => ({
  useRouter: () => ({
    push: jest.fn(),
  }),
}));

describe('ActivityFeed', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('renders a list of posts', async () => {
    render(<ActivityFeed countryFilter="" blockedUserIds={[]} initialPosts={[]} />);

    // Fast-forward timers
    await act(async () => {
      jest.runAllTimers();
    });

    const post1 = await screen.findByText('This is a test post 1');
    const post2 = await screen.findByText('This is a test post 2');

    expect(post1).toBeInTheDocument();
    expect(post2).toBeInTheDocument();
  });
});
