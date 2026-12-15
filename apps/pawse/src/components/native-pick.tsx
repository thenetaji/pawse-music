import type { NativePick as IosPick } from "./native-pick.ios";

/** Only iOS has a native pull-down menu for settings rows; elsewhere a row opens the action sheet. */
export const NativePick: typeof IosPick | null = null;
