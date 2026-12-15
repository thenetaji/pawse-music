import { InteractionManager } from "react-native";

/** Leave navigation and two rendered frames clear before loading or revealing the pet. */
export function afterPetSettles(run: () => void, delay = 350): () => void {
  let cancelled = false;
  let frame = 0;
  let interaction: ReturnType<typeof InteractionManager.runAfterInteractions> | undefined;
  const timer = setTimeout(() => {
    interaction = InteractionManager.runAfterInteractions(() => {
      if (cancelled) return;
      frame = requestAnimationFrame(() => {
        if (cancelled) return;
        frame = requestAnimationFrame(() => {
          if (!cancelled) run();
        });
      });
    });
  }, delay);
  return () => {
    cancelled = true;
    clearTimeout(timer);
    interaction?.cancel();
    cancelAnimationFrame(frame);
  };
}
