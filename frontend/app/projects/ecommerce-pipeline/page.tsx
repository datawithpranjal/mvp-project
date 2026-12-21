import { tdfMetadata } from "../../../lib/public-seo";
import { OrderReplayProject } from "../../../components/projects/OrderReplayProject";

export const metadata = tdfMetadata("/projects/ecommerce-pipeline");

export default function EcommercePipelinePage() {
  return <OrderReplayProject />;
}
