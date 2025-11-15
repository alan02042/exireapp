import {
  initializeTestEnvironment,
  assertFails,
  assertSucceeds,
  RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import { doc, setDoc, getDoc, updateDoc, deleteDoc } from 'firebase/firestore';
import fs from 'fs';
import path from 'path';

// Helper to create authenticated Firestore contexts with custom claims
function getAuthedFirestore(
  env: RulesTestEnvironment,
  auth: { uid: string; token?: Record<string, any> } | null,
) {
  if (!auth) {
    return env.unauthenticatedContext().firestore();
  }
  return env.authenticatedContext(auth.uid, auth.token).firestore();
}

describe('Firestore security rules: Explore events', () => {
  let env: RulesTestEnvironment;

  beforeAll(async () => {
    env = await initializeTestEnvironment({
      projectId: 'demo-explore-test',
      firestore: {
        rules: fs.readFileSync(path.resolve(__dirname, '../../', 'firestore.rules'), 'utf8'),
        host: 'localhost',
        port: 8080,
      },
    });
  });

  afterEach(async () => {
    await env.clearFirestore();
  });

  afterAll(async () => {
    await env.cleanup();
  });

  const BASE_EVENT = (uid: string) => ({
    name: 'Coffee Crawl',
    description: 'Local roasters showcase.',
    city: 'Edmonton',
    state: 'AB',
    activityType: 'food',
    isFree: true,
    sponsored: false,
    eventDate: 1730000000000,
    createdAt: 1730000000000,
    organizerId: uid,
  });

  // Test CREATE operations
  describe('create', () => {
    test('unauthenticated user cannot create an event', async () => {
      const db = getAuthedFirestore(env, null);
      const eventRef = doc(db, 'events/e1');
      await assertFails(setDoc(eventRef, BASE_EVENT('u1')));
    });

    test('standard user cannot create an event', async () => {
      const db = getAuthedFirestore(env, { uid: 'user1' });
      const eventRef = doc(db, 'events/e2');
      await assertFails(setDoc(eventRef, BASE_EVENT('user1')));
    });

    test('unverified business user cannot create an event', async () => {
      const db = getAuthedFirestore(env, { uid: 'biz_unverified', token: { role: 'business' } });
      const eventRef = doc(db, 'events/e3');
      await assertFails(setDoc(eventRef, BASE_EVENT('biz_unverified')));
    });

    test('verified business user can create a non-sponsored event', async () => {
      const db = getAuthedFirestore(env, {
        uid: 'biz_verified',
        token: { businessVerified: true, capabilities: { canPostEvents: true } },
      });
      const eventRef = doc(db, 'events/e4');
      await assertSucceeds(setDoc(eventRef, BASE_EVENT('biz_verified')));
    });

    test('verified business user cannot create an event for another user', async () => {
      const db = getAuthedFirestore(env, {
        uid: 'biz_verified_owner',
        token: { businessVerified: true, capabilities: { canPostEvents: true } },
      });
      const eventRef = doc(db, 'events/e5');
      await assertFails(setDoc(eventRef, BASE_EVENT('another_user_id')));
    });

    test('verified business with capability can create a sponsored event', async () => {
      const db = getAuthedFirestore(env, {
        uid: 'biz_sponsor',
        token: { businessVerified: true, capabilities: { canPostEvents: true } },
      });
      const eventRef = doc(db, 'events/e6');
      const sponsoredEvent = { ...BASE_EVENT('biz_sponsor'), sponsored: true };
      await assertSucceeds(setDoc(eventRef, sponsoredEvent));
    });

    test('verified business without capability cannot create a sponsored event', async () => {
      const db = getAuthedFirestore(env, {
        uid: 'biz_no_sponsor_cap',
        token: { businessVerified: true, capabilities: { canPostEvents: false } },
      });
      const eventRef = doc(db, 'events/e7');
      const sponsoredEvent = { ...BASE_EVENT('biz_no_sponsor_cap'), sponsored: true };
      await assertFails(setDoc(eventRef, sponsoredEvent));
    });
  });

  // Test UPDATE operations
  describe('update', () => {
    beforeEach(async () => {
      // Seed an event document as the owner
      const ownerDb = getAuthedFirestore(env, {
        uid: 'owner',
        token: { businessVerified: true, capabilities: { canPostEvents: true } },
      });
      await setDoc(doc(ownerDb, 'events/updatable'), BASE_EVENT('owner'));
    });

    test('owner can update their own event', async () => {
      const db = getAuthedFirestore(env, {
        uid: 'owner',
        token: { businessVerified: true, capabilities: { canPostEvents: true } },
      });
      const eventRef = doc(db, 'events/updatable');
      await assertSucceeds(updateDoc(eventRef, { name: 'Updated Name' }));
    });

    test('non-owner cannot update an event', async () => {
      const db = getAuthedFirestore(env, {
        uid: 'non_owner',
        token: { businessVerified: true, capabilities: { canPostEvents: true } },
      });
      const eventRef = doc(db, 'events/updatable');
      await assertFails(updateDoc(eventRef, { name: 'Malicious Update' }));
    });
  });

  // Test DELETE operations
  describe('delete', () => {
    beforeEach(async () => {
      // Seed an event document as the owner
      const ownerDb = getAuthedFirestore(env, {
        uid: 'owner_deleter',
        token: { businessVerified: true, capabilities: { canPostEvents: true } },
      });
      await setDoc(doc(ownerDb, 'events/deletable'), BASE_EVENT('owner_deleter'));
    });

    test('owner can delete their own event', async () => {
      const db = getAuthedFirestore(env, {
        uid: 'owner_deleter',
        token: { businessVerified: true, capabilities: { canPostEvents: true } },
      });
      const eventRef = doc(db, 'events/deletable');
      await assertSucceeds(deleteDoc(eventRef));
});

    test('non-owner cannot delete an event', async () => {
      const db = getAuthedFirestore(env, {
        uid: 'non_owner_deleter',
        token: { businessVerified: true, capabilities: { canPostEvents: true } },
      });
      const eventRef = doc(db, 'events/deletable');
      await assertFails(deleteDoc(eventRef));
    });
  });

  // Test READ operations
  describe('read', () => {
    beforeEach(async () => {
      // Seed an event that can be read by the public
      const ownerDb = getAuthedFirestore(env, {
        uid: 'reader_owner',
        token: { businessVerified: true, capabilities: { canPostEvents: true } },
      });
      await setDoc(doc(ownerDb, 'events/readable'), BASE_EVENT('reader_owner'));
    });

    test('unauthenticated user can read an event', async () => {
      const db = getAuthedFirestore(env, null);
      const eventRef = doc(db, 'events/readable');
      await assertSucceeds(getDoc(eventRef));
    });

    test('any authenticated user can read an event', async () => {
      const db = getAuthedFirestore(env, { uid: 'random_user' });
      const eventRef = doc(db, 'events/readable');
      await assertSucceeds(getDoc(eventRef));
    });
  });
});
