import algoliasearch from "algoliasearch/lite";
import type { SearchClient } from "instantsearch.js"; // <- use IS.js type

export function createAlgoliaClient(appId: string, apiKey: string): SearchClient {
  // The algolia client is structurally compatible; cast to the IS.js SearchClient
  return algoliasearch(appId, apiKey) as unknown as SearchClient;
}

export type { SearchClient };
