import { tdfMetadata } from "../../lib/public-seo";
import { PracticeHub } from "../../components/practice-hub";

export const metadata = tdfMetadata("/labs");

export default function LabsPage() {
  return <PracticeHub />;
}
