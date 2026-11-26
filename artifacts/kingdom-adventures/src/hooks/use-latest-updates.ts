import { useSyncExternalStore } from "react";
import { latestReleaseNote } from "@/lib/release-notes";

const storageKey = "ka_latest_updates_seen";
// Include the content so edits to the latest release on the same date count as new.
const releaseVersion = JSON.stringify(latestReleaseNote);
let openedInThisTab = false;

function isUnread() {
  if (openedInThisTab) return false;
  try {
    return window.localStorage.getItem(storageKey) !== releaseVersion;
  } catch {
    return true;
  }
}

function subscribe(onChange: () => void) {
  const onStorage = (event: StorageEvent) => {
    if (event.key === storageKey || event.key === null) onChange();
  };
  window.addEventListener("storage", onStorage);
  return () => window.removeEventListener("storage", onStorage);
}

export function useLatestUpdatesUnread() {
  return useSyncExternalStore(subscribe, isUnread, () => false);
}

export function markLatestUpdatesOpened() {
  openedInThisTab = true;
  try {
    if (window.localStorage.getItem(storageKey) !== releaseVersion) {
      window.localStorage.setItem(storageKey, releaseVersion);
    }
  } catch {
    // The badge can still clear for this tab if storage is unavailable.
  }
}
