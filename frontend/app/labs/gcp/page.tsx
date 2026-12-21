import { tdfMetadata } from "../../../lib/public-seo";
import { GcpPubsubLab } from "../../../components/labs/GcpPubsubLab";

export const metadata = tdfMetadata("/labs/gcp");

export default function GcpPage() {
  return <GcpPubsubLab />;
}
