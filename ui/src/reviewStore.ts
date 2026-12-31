import { create } from 'zustand';
import { initialLocale } from './i18n.ts';
import type { Annotation, DiffMode, Drag, Locale, ReviewData, Selection, SidebarTab } from './types.ts';

interface ReviewState {
  locale: Locale;
  review: ReviewData | null;
  selectedRevision: number;
  selectedGroup: number;
  diffMode: DiffMode;
  sliderPosition: number;
  sidebarTab: SidebarTab;
  annotations: Annotation[];
  drafts: Record<string, { selection: Selection; comment: string }>;
  active: number | null;
  zoom: number;
  groupZooms: Record<number, number>;
  drag: Drag | null;
  status: string;
  setLocale: (locale: Locale) => void;
  setReview: (review: ReviewData | null | ((current: ReviewData | null) => ReviewData | null)) => void;
  setSelectedRevision: (value: number | ((current: number) => number)) => void;
  setSelectedGroup: (value: number) => void;
  setDiffMode: (mode: DiffMode) => void;
  setSliderPosition: (value: number) => void;
  setSidebarTab: (tab: SidebarTab) => void;
  setAnnotations: (value: Annotation[] | ((current: Annotation[]) => Annotation[])) => void;
  removeAnnotation: (index: number) => void;
  setDraft: (snapshotId: string, selection: Selection | null) => void;
  setComment: (snapshotId: string, comment: string) => void;
  clearDrafts: () => void;
  setActive: (value: number | null) => void;
  setZoom: (value: number | ((current: number) => number)) => void;
  setDrag: (value: Drag | null) => void;
  setStatus: (value: string) => void;
}

const resolve = <T>(value: T | ((current: T) => T), current: T): T =>
  typeof value === 'function' ? (value as (current: T) => T)(current) : value;

export const useReviewStore = create<ReviewState>((set) => ({
  locale: initialLocale(),
  review: null,
  selectedRevision: 1,
  selectedGroup: 0,
  diffMode: 'off',
  sliderPosition: 50,
  sidebarTab: 'comments',
  annotations: [],
  drafts: {},
  active: null,
  zoom: 1,
  groupZooms: {},
  drag: null,
  status: 'loading',
  setLocale: (locale) => set({ locale }),
  setReview: (value) => set((state) => ({ review: resolve(value, state.review) })),
  setSelectedRevision: (value) => set((state) => ({ selectedRevision: resolve(value, state.selectedRevision) })),
  setSelectedGroup: (selectedGroup) =>
    set((state) => {
      if (selectedGroup === state.selectedGroup) return state;
      return {
        selectedGroup,
        groupZooms: { ...state.groupZooms, [state.selectedGroup]: state.zoom },
        zoom: state.groupZooms[selectedGroup] ?? 1,
      };
    }),
  setDiffMode: (diffMode) => set({ diffMode }),
  setSliderPosition: (sliderPosition) => set({ sliderPosition }),
  setSidebarTab: (sidebarTab) => set({ sidebarTab }),
  setAnnotations: (value) => set((state) => ({ annotations: resolve(value, state.annotations) })),
  removeAnnotation: (index) =>
    set((state) => ({
      annotations: state.annotations.filter((_, item) => item !== index),
      active: null,
    })),
  setDraft: (id, selection) =>
    set((state) => {
      const drafts = { ...state.drafts };
      if (selection) drafts[id] = { selection, comment: '' };
      else delete drafts[id];
      return { drafts };
    }),
  setComment: (id, comment) =>
    set((state) => {
      const draft = state.drafts[id];
      if (!draft) return state;
      return { drafts: { ...state.drafts, [id]: { ...draft, comment } } };
    }),
  clearDrafts: () => set({ drafts: {} }),
  setActive: (active) => set({ active }),
  setZoom: (value) => set((state) => ({ zoom: resolve(value, state.zoom) })),
  setDrag: (drag) => set({ drag }),
  setStatus: (status) => set({ status }),
}));
