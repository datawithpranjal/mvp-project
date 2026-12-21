import { tdfMetadata } from "../../lib/public-seo";
import { SystemDesignStudio } from "../../components/system-design/SystemDesignStudio";

export const metadata = tdfMetadata("/system-design");

export default function SystemDesignPage() {
  return <SystemDesignStudio />;
}
