// What the phone's video decoders can do. False without the module (web, desktop, older builds).
import { requireOptionalNativeModule } from "expo";

const native = requireOptionalNativeModule<{ hardwareAv1: boolean }>(
  "PawseCodecs",
);

/** AV1 decodes in hardware, so 1440p and 4K play smoothly. */
export const hardwareAv1 = native?.hardwareAv1 ?? false;
