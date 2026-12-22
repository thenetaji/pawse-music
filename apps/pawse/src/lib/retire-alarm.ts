import { Alert } from "react-native";

import { PawseAlarm } from "../../modules/pawse-alarm";
import { kv } from "../data/storage";

const KEY = "pawse.alarm.v1";

/** The wake-up alarm is gone from the app. One still set on the phone is turned off here, and said out loud: someone may rely on it. */
export async function retireAlarm(): Promise<void> {
  const raw = await kv.get(KEY);
  if (!raw) return;
  await PawseAlarm.cancel();
  await kv.removeItem(KEY);
  let on = false;
  try {
    on = !!(JSON.parse(raw) as { state?: { on?: boolean } }).state?.on;
  } catch {
    // Unreadable: nothing to tell.
  }
  if (on)
    Alert.alert(
      "Your Pawse alarm is off",
      "Pawse no longer has a wake-up alarm. Set one in your phone's Clock app.",
    );
}
