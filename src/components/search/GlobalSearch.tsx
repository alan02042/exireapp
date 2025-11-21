// src/components/search/GlobalSearch.tsx
"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import clsx from "clsx"; // NEW
import { useAuth } from "@/lib/auth";
import { createAlgoliaClient } from "@/lib/algolia";
import {
  InstantSearch,
  Hits,
  Index,
  Highlight,
  connectSearchBox,
} from "react-instantsearch-dom";
import type { Hit as AlgoliaHit } from "instantsearch.js";
import { Search as SearchIcon } from "lucide-react";
import { getAuth } from "firebase/auth";
import { app } from "@/lib/firebase";
import type { SearchClient } from "instantsearch.js";
import Image from 'next/image';

type Hit = AlgoliaHit<Record<string, any>>;

type GlobalSearchProps = {
  /** Optional right-side content next to the input (e.g., a Cancel button) */
  headerRight?: React.ReactNode;
  /** Optional classes for the right-side container (e.g., basis-[20%] text-right) */
  headerRightClassName?: string;
};

// ----- Custom SearchBox (v4 style) -----
const SearchInput = ({
  currentRefinement,
  refine,
}: {
  currentRefinement: string;
  refine: (v: string) => void;
}) => {
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  return (
    <div className="relative">
      <SearchIcon className="pointer-events-none absolute left-4 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
      <input
        ref={inputRef}
        type="search"
        placeholder="Search"
        value={currentRefinement}
        onChange={(e) => refine(e.target.value)}
        className="w-full h-11 rounded-full pl-10 pr-4 bg-muted/40 text-foreground placeholder:text-muted-foreground border border-border"
      />
    </div>
  );
};

const SearchBox = connectSearchBox(SearchInput);

// ----- Hit renderers -----
function UserHit({ hit }: { hit: Hit }) {
  const a = hit as any;
  const avatar =
    typeof a.avatarUrl === "string" && a.avatarUrl.length > 0
      ? a.avatarUrl
      : "/avatar-fallback.png";
  return (
    <div className="flex items-center gap-3 py-2">
      <Image src={avatar} alt="" className="size-8 rounded-full object-cover" loading="lazy" />
      <div className="text-sm">
        <div className="font-medium">
          <Highlight attribute="handle" hit={hit} />
        </div>
        <div className="text-muted-foreground">
          {a.city}
          {a.state ? `, ${a.state}` : ""}
        </div>
      </div>
    </div>
  );
}

function GroupHit({ hit }: { hit: Hit }) {
  const a = hit as any;
  return (
    <div className="py-2">
      <div className="font-medium">
        <Highlight attribute="name" hit={hit} />
      </div>
      <div className="text-xs text-muted-foreground">
        {a.city}
        {a.state ? `, ${a.state}` : ""} · {a.category} · {a.groupType}
      </div>
    </div>
  );
}

export default function GlobalSearch({ headerRight, headerRightClassName }: GlobalSearchProps) {
  const { loading: authLoading } = useAuth(); // we don't rely on currentUser here
  const [appId, setAppId] = useState<string>();
  const [apiKey, setApiKey] = useState<string>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let mounted = true;
    (async () => {
      if (authLoading) return;

      const authUser = getAuth(app).currentUser;
      if (!authUser) {
        setLoading(false); // not signed in
        return;
      }

      try {
        const idToken = await authUser.getIdToken();
        const res = await fetch("/api/search/key", {
          headers: { Authorization: `Bearer ${idToken}` },
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();
        if (!mounted) return;
        setAppId(data.appId);
        setApiKey(data.apiKey);
        setError(null);
      } catch (e) {
        if (!mounted) return;
        console.error("[GlobalSearch] key fetch failed:", e);
        setError("Search unavailable");
      } finally {
        if (mounted) setLoading(false);
      }
    })();
    return () => {
      mounted = false;
    };
  }, [authLoading]);

  const searchClient: SearchClient | null = useMemo(() => {
    if (!appId || !apiKey) return null;
    return createAlgoliaClient(appId, apiKey);
  }, [appId, apiKey]);

  // Loading / unauth / no-client: render disabled shell, but keep header row layout
  if (authLoading || loading || !searchClient) {
    return (
      <>
        <div className="flex items-center gap-2">
          <div className="flex-1 min-w-0">
            <div className="relative">
              <SearchIcon className="pointer-events-none absolute left-4 top-1/2 size-5 -translate-y-1/2 text-muted-foreground" />
              <input
                type="search"
                placeholder="Search"
                disabled
                className="w-full h-11 rounded-full pl-10 pr-4 bg-muted/40 text-foreground placeholder:text-muted-foreground border border-border"
              />
            </div>
          </div>
          {headerRight && (
            <div className={clsx("shrink-0", headerRightClassName)}>
              {headerRight}
            </div>
          )}
        </div>
        <div className="mt-2 text-xs text-muted-foreground text-center">
          {authLoading || loading ? "Loading search…" : error ?? "Sign in to search"}
        </div>
      </>
    );
  }

  // Ready
  return (
    <InstantSearch searchClient={searchClient} indexName="exire_users">
      {/* Header row: input (left) + optional right slot */}
      <div className="flex items-center gap-2">
        <div className="flex-1 min-w-0">
          <SearchBox />
        </div>
        {headerRight && (
          <div className={clsx("shrink-0", headerRightClassName)}>
            {headerRight}
          </div>
        )}
      </div>

      {/* Results below */}
      <div className="mt-3">
        <h3 className="text-sm font-semibold mb-2">Users</h3>
        <Hits hitComponent={UserHit} />
      </div>

      <Index indexName="exire_groups">
        <div className="mt-6">
          <h3 className="text-sm font-semibold mb-2">Groups</h3>
          <Hits hitComponent={GroupHit} />
        </div>
      </Index>
    </InstantSearch>
  );
}
