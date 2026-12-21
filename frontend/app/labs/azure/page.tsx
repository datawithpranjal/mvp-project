import { tdfMetadata } from "../../../lib/public-seo";
import { AzureAdfLab } from "../../../components/labs/AzureAdfLab";

export const metadata = tdfMetadata("/labs/azure");

export default function AzurePage() { return <AzureAdfLab />; }
