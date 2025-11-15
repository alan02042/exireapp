// tests/security-rules/firestore.test.ts
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import { setDoc, doc, getDoc, deleteDoc } from 'firebase/firestore';
import { readFileSync } from 'fs';

let testEnv: RulesTestEnvironment;

beforeAll(async () => {
  testEnv = await initializeTestEnvironment({
    projectId: 'exire-go-out-find-connections',
    firestore: {
      rules: readFileSync('firestore.rules', 'utf8'),
      host: 'localhost',
      port: 8080,
    },
  });
});

afterAll(async () => {
  await testEnv.cleanup();
});

describe('Firestore Security Rules', () => {
  it('should not allow unauthenticated users to read from the posts collection', async () => {
    const unauthedDb = testEnv.unauthenticatedContext().firestore();
    await assertFails(getDoc(doc(unauthedDb, 'posts/testPost')));
  });

  it('should allow authenticated users to create a post', async () => {
    const authedDb = testEnv.authenticatedContext('testUser').firestore();
    await assertSucceeds(
      setDoc(doc(authedDb, 'posts/testPost'), {
        userId: 'testUser',
        content: 'This is a test post.',
      })
    );
  });

  it('should not allow users to create a post for another user', async () => {
    const authedDb = testEnv.authenticatedContext('testUser').firestore();
    await assertFails(
      setDoc(doc(authedDb, 'posts/testPost'), {
        userId: 'anotherUser',
        content: 'This is a test post.',
      })
    );
  });

  it('should allow the owner to delete their own post', async () => {
    const authedDb = testEnv.authenticatedContext('testUser').firestore();
    await setDoc(doc(authedDb, 'posts/testPost'), {
      userId: 'testUser',
      content: 'This is a test post.',
    });
    await assertSucceeds(deleteDoc(doc(authedDb, 'posts/testPost')));
  });

  it('should not allow another user to delete a post', async () => {
    const ownerDb = testEnv.authenticatedContext('ownerUser').firestore();
    await setDoc(doc(ownerDb, 'posts/testPost'), {
      userId: 'ownerUser',
      content: 'This is a test post.',
    });
    const otherDb = testEnv.authenticatedContext('otherUser').firestore();
    await assertFails(deleteDoc(doc(otherDb, 'posts/testPost')));
  });
});
