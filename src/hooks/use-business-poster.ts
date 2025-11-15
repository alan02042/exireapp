import { useEffect, useState } from "react";
import { getAuth } from "firebase/auth";

type PosterState =
  | { status: "loading" }
  | { status: "allowed"; reason?: string }
  | { status: "blocked"; reason: string };

// Simple in-memory cache for this session
let cachedState: PosterState | null = null;

export function useBusinessPoster(): PosterState {
  const [state, setState] = useState<PosterState>(cachedState ?? { status: "loading" });

  useEffect(() => {
    // If already decided in this session, don't fetch again
    if (cachedState && cachedState.status !== "loading") return;

    let mounted = true;

    (async () => {
      try {
        const user = getAuth().currentUser;
        if (!user) {
          const next: PosterState = { status: "blocked", reason: "Not signed in." };
          cachedState = next;
          if (mounted) setState(next);
          return;
        }

        const idToken = await user.getIdToken();
        const res = await fetch("/api/events/preflight", {
          headers: { Authorization: `Bearer ${idToken}` },
        });
        const json: { allowed?: boolean; reason?: string } = await res.json();

        const next: PosterState = res.ok && json.allowed
          ? { status: "allowed", reason: json.reason }
          : { status: "blocked", reason: json.reason ?? "Not allowed." };

        cachedState = next;
        if (mounted) setState(next);
      } catch {
        const next: PosterState = {
          status: "blocked",
          reason: "Unable to verify posting privileges.",
        };
        cachedState = next;
        if (mounted) setState(next);
      }
    })();

    return () => {
      mounted = false;
    };
  }, []);

  return state;
}
