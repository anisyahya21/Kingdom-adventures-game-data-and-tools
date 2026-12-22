import { lazy, Suspense, useEffect, useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";

function JobPreviewUnavailable({ jobName, open, onOpenChange }: {
  jobName: string | null; open: boolean; onOpenChange: (open: boolean) => void;
}) {
  if (!jobName) return null;
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Job preview unavailable</DialogTitle>
          <DialogDescription>Open {jobName} in a new tab to keep your current work here.</DialogDescription>
        </DialogHeader>
        <a className="text-sm font-medium underline" target="_blank" rel="noopener noreferrer"
          href={`${import.meta.env.BASE_URL}jobs/${encodeURIComponent(jobName)}`}>Open {jobName}</a>
      </DialogContent>
    </Dialog>
  );
}

const JobQuickPreviewDialog = lazy(() => import("./job-quick-preview-dialog").then(
  module => ({ default: module.JobQuickPreviewDialog }),
  () => ({ default: JobPreviewUnavailable }),
));

function decodeJobNameFromAnchor(anchor: HTMLAnchorElement): string | null {
  const href = anchor.getAttribute("href");
  if (!href) return null;
  const url = new URL(anchor.href, window.location.origin);
  if (url.origin !== window.location.origin) return null;

  const base = import.meta.env.BASE_URL.replace(/\/$/, "");
  const prefix = `${base}/jobs/`;
  if (!url.pathname.startsWith(prefix)) return null;

  const encodedName = url.pathname.slice(prefix.length);
  if (!encodedName) return null;

  try {
    return decodeURIComponent(encodedName).trim();
  } catch {
    return encodedName.trim();
  }
}

export function GlobalJobPreview() {
  const [open, setOpen] = useState(false);
  const [jobName, setJobName] = useState<string | null>(null);

  useEffect(() => {
    const onDocumentClick = (event: MouseEvent) => {
      if (event.defaultPrevented) return;
      if (event.button !== 0) return;
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;

      const target = event.target as HTMLElement | null;
      if (!target) return;
      const anchor = target.closest("a") as HTMLAnchorElement | null;
      if (!anchor) return;
      if (anchor.dataset.jobPreviewBypass === "true") return;
      if (anchor.target === "_blank" || anchor.hasAttribute("download")) return;

      const decodedJobName = decodeJobNameFromAnchor(anchor);
      if (!decodedJobName) return;

      event.preventDefault();
      setJobName(decodedJobName);
      setOpen(true);
    };

    document.addEventListener("click", onDocumentClick, true);
    return () => document.removeEventListener("click", onDocumentClick, true);
  }, []);

  if (!jobName) return null;
  return (
    <Suspense fallback={
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Job preview</DialogTitle>
            <DialogDescription>Loading {jobName}…</DialogDescription>
          </DialogHeader>
        </DialogContent>
      </Dialog>
    }>
      <JobQuickPreviewDialog jobName={jobName} open={open} onOpenChange={setOpen} />
    </Suspense>
  );
}
