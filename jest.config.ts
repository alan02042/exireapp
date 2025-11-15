// jest.config.ts
import nextJest from 'next/jest.js';

const createJestConfig = nextJest({ dir: './' });

// We don't import the Jest `Config` type to avoid version/type issues.
// Just let this be inferred as "any" – it's fine for config.
const config = {
  coverageProvider: 'v8',
  testEnvironment: 'jsdom', // use per-file pragma for route tests: /** @jest-environment node */
  setupFilesAfterEnv: ['<rootDir>/tests/jest.setup.ts'],
  clearMocks: true,

  moduleNameMapper: {
    '^@/(.*)$': '<rootDir>/src/$1',

    // UI icon mock (already present)
    '^lucide-react$': '<rootDir>/tests/mocks/lucide-react.js',

    // Client Firebase singletons
    '^firebase/app$': '<rootDir>/tests/mocks/firebase.js',
    '^firebase/auth$': '<rootDir>/tests/mocks/firebase-auth.js',
    '^firebase/firestore$': '<rootDir>/tests/mocks/firebase-firestore.js',

    // Admin SDK + our admin wrapper
    '^firebase-admin$': '<rootDir>/tests/mocks/firebase-admin.js',
    '^firebase-admin/firestore$': '<rootDir>/tests/mocks/firebase-admin-firestore.js',
    '^firebase-admin/auth$': '<rootDir>/tests/mocks/firebase-admin-auth.js',
    '^@/lib/firebase-admin$': '<rootDir>/tests/mocks/lib-firebase-admin.js',

    // If your client code imports this singleton
    '^@/lib/firebase$': '<rootDir>/tests/mocks/lib-firebase.js',
  },
};

export default createJestConfig(config);
