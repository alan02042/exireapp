// src/lib/use-claims.ts
import { useAuth } from "@/lib/auth";
import {
  canPostEvents,
  canCreateSponsored,
  isAdmin,
  isBusinessAdmin,
  isBusinessVerified,
  type Claims,
} from "@/lib/auth-claims";

type ExposedClaims = Partial<Claims> | null;

export function useClaims(): {
  // raw
  claims: ExposedClaims;
  businessVerified: boolean;
  businessAdmin: boolean;
  canCreateSponsoredPosts: boolean; // raw from capabilities if present

  // derived
  canPostEvents: boolean;
  canCreateSponsored: boolean; // kept for compatibility; computed via canCreateSponsoredPosts
  isAdmin: boolean;
  isBusinessAdmin: boolean;
  isBusinessVerified: boolean;

  // lifecycle
  loading: boolean;
  refreshClaims: () => Promise<void>;
} {
  const { claims, loading, refreshClaims } = useAuth();

  const rawBusinessVerified = !!(claims as any)?.businessVerified;
  const rawBusinessAdmin = !!(claims as any)?.businessAdmin;
  const rawCanCreateSponsoredPosts =
    !!(claims as any)?.capabilities?.canCreateSponsoredPosts;

  return {
    // raw
    claims,
    businessVerified: rawBusinessVerified,
    businessAdmin: rawBusinessAdmin,
    canCreateSponsoredPosts: rawCanCreateSponsoredPosts,

    // derived
    canPostEvents: canPostEvents(claims),
    // compatibility alias powered by the standardized helper:
    canCreateSponsored: canCreateSponsored(claims),
    isAdmin: isAdmin(claims),
    isBusinessAdmin: isBusinessAdmin(claims),
    isBusinessVerified: isBusinessVerified(claims),

    // lifecycle
    loading,
    refreshClaims,
  };
}
