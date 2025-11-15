"use client"

import { ReactNode, createContext, useContext, useRef } from "react"
import { useUIStore } from "./use-ui-store"
import { type StoreApi, useStore } from "zustand"

type UIStore = ReturnType<typeof useUIStore>

export const UIStoreContext = createContext<StoreApi<UIStore> | null>(null)

export const UIStoreProvider = ({ children }: { children: ReactNode }) => {
  const storeRef = useRef<StoreApi<UIStore>>()
  if (!storeRef.current) {
    storeRef.current = useUIStore
  }

  return (
    <UIStoreContext.Provider value={storeRef.current}>
      {children}
    </UIStoreContext.Provider>
  )
}

export const useUIContext = <T,>(selector: (store: UIStore) => T): T => {
  const uiStoreContext = useContext(UIStoreContext)

  if (!uiStoreContext) {
    throw new Error("useUIContext must be used within a UIStoreProvider")
  }

  return useStore(uiStoreContext, selector)
}