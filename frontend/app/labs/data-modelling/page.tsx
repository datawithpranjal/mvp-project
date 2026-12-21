import { tdfMetadata } from "../../../lib/public-seo";
import { DataModellingLab } from "../../../components/labs/DataModellingLab";

export const metadata = tdfMetadata("/labs/data-modelling");

export default function DataModellingPage() {
  return <DataModellingLab />;
}
