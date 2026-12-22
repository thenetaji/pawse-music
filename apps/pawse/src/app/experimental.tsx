import { Platform, StyleSheet, Text } from "react-native";
import { PawseIsland } from "../../modules/pawse-island-android";
import { Link, Pick, Section, Toggle } from "../components/settings-rows";
import { Screen } from "../components/ui";
import { PEEK_PETS, peekCat } from "../features/cat/island-peek";
import { useAiStatus } from "../lib/ai/model";
import { useSetting } from "../lib/settings";

export default function Experimental() {
  const videos = useSetting("videos", true);
  const status = useAiStatus();
  const peeks = useSetting("catPeek", false);
  const onDevice = !!status && status !== "unavailable";
  return (
    <Screen title="Experimental" back bottomInset={60}>
      <Text style={styles.intro}>
        Features still being tested. They may change or be removed.
      </Text>
      {Platform.OS !== "web" ? (
        <Section title="Dynamic Island">
          <Toggle
            k="catPeek"
            label="Pet on the island"
            hint="Sits at the top of the screen while a song is selected."
            def={false}
          />
          {peeks ? (
            <>
              <Pick
                k="catPeekPet"
                label="Pet"
                def="artwork"
                options={PEEK_PETS}
              />
              {Platform.OS === "android" ? (
                <Toggle
                  k="androidPill"
                  label="Show outside Pawse"
                  hint="Around the camera in other apps, while music plays."
                  def={false}
                  onChange={(v) => {
                    if (v && !PawseIsland.hasOverlayPermission())
                      PawseIsland.requestOverlayPermission();
                  }}
                />
              ) : (
                <Toggle
                  k="pawseIsland"
                  label="Show outside Pawse"
                  hint="In the Dynamic Island next to the artwork, while music plays."
                  def={false}
                />
              )}
              <Link label="Preview" onPress={() => peekCat("like")} />
            </>
          ) : null}
        </Section>
      ) : null}
      {onDevice ? (
        <>
          <Section title="On-device">
            {videos ? (
              <Toggle
                k="aiSponsors"
                label="Find sponsor segments"
                hint="For videos SponsorBlock doesn't cover. Asks before skipping."
                def={false}
              />
            ) : null}
            <Toggle
              k="aiDj"
              label="Describe a mix"
              hint="Type what you want to hear, such as “rainy 90s Bollywood”."
              def={false}
            />
          </Section>
          <Text style={styles.note}>
            {status === "ready"
              ? "Uses Apple Intelligence on this iPhone. Nothing is sent to a server."
              : status === "downloadable"
                ? "Apple Intelligence downloads once, the first time you use one of these."
                : "Apple Intelligence is still getting ready on this iPhone."}
          </Text>
        </>
      ) : status ? (
        <Text style={styles.note}>
          More features here need an iPhone with Apple Intelligence.
        </Text>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  intro: {
    color: "rgba(255,255,255,0.6)",
    fontSize: 15,
    lineHeight: 21,
    paddingHorizontal: 20,
    marginTop: 4,
  },
  note: {
    color: "rgba(255,255,255,0.5)",
    fontSize: 13.5,
    lineHeight: 19,
    paddingHorizontal: 20,
    marginTop: 10,
  },
});
