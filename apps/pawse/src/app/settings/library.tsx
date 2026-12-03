import { Platform } from "react-native";

import { DownloadOptions } from "../../components/download-options";
import { Link, Section } from "../../components/settings-rows";
import { Screen } from "../../components/ui";
import { push } from "../../lib/nav";

export default function LibrarySettings() {
  return (
    <Screen title="Library and downloads" back bottomInset={60}>
      {Platform.OS !== "web" ? <DownloadOptions manage /> : null}

      <Section title="Library">
        <Link label="Import music library" onPress={() => push("/import")} />
      </Section>
    </Screen>
  );
}
