import { create } from "zustand";

/** The desktop top bar's search field; the search page reads it instead of drawing its own. */
export const useDesktopSearch = create<{
  text: string;
  /** Bumped by Enter in the field, so the page searches even for the same text again. */
  submitted: number;
  /** The top bar is on screen, so the search page hides its own field. */
  active: boolean;
}>(() => ({ text: "", submitted: 0, active: false }));

export const setDesktopSearchText = (text: string) =>
  useDesktopSearch.setState({ text });
