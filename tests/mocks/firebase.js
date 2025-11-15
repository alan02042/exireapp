// tests/mocks/firebase.js
jest.mock('firebase/app', () => ({
  initializeApp: () => ({}),
}));
