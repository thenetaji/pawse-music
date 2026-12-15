import { useEffect } from "react";

import type { RivePetProps } from "./rive-pet";

/** The Rive runtime is native only; the web build falls back to the drawn cat. */
export function RivePet({ onFail }: RivePetProps) {
  useEffect(() => onFail?.(), [onFail]);
  return null;
}
