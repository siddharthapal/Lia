import { create } from 'zustand';

interface UIState {
  selectedMemberId: string | null; // null = All Household Members
  selectedCalendarDate: string;    // YYYY-MM-DD
  setSelectedMemberId: (id: string | null) => void;
  setSelectedCalendarDate: (date: string) => void;
}

const todayIso = new Date().toISOString().slice(0, 10);

export const useUIStore = create<UIState>((set) => ({
  selectedMemberId: null,
  selectedCalendarDate: todayIso,
  setSelectedMemberId: (id) => set({ selectedMemberId: id }),
  setSelectedCalendarDate: (date) => set({ selectedCalendarDate: date }),
}));
