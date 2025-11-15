"use client";

import { create } from "zustand"

type UIState = {
  isModalOpen: boolean
  toggleModal: () => void
  closeModal: () => void
}

export const useUIStore = create<UIState>((set) => ({
  isModalOpen: false,
  toggleModal: () => set((state) => ({ isModalOpen: !state.isModalOpen })),
  closeModal: () => set({ isModalOpen: false }),
}))
