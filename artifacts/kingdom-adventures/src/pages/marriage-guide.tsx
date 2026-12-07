import { PageHeader } from "@/components/ka/page-header";
import content from "./marriage-guide-content.html?raw";
import "./marriage-guide.css";

export default function MarriageGuide() {
  return (
    <article className="mx-auto w-full max-w-6xl px-4 py-6 sm:px-6 sm:py-10">
      <PageHeader title="Marriage Guide" artworkKey="/match-finder" />
      <div className="marriage-guide space-y-5 leading-relaxed" dangerouslySetInnerHTML={{ __html: content }} />
    </article>
  );
}
