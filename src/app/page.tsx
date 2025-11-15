// src/app/page.tsx
// The middleware decides where "/" goes (to /feed or /auth/*), so this never renders.
export default function Root() {
  return null;
}
