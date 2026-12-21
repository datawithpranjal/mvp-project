import { tdfMetadata } from "../../lib/public-seo";
import { BrokenPipelineLab } from "../../components/scenarios/BrokenPipelineLab";

export const metadata = tdfMetadata("/scenarios");

export default function ScenariosPage() {
  return (
    <main className="mx-auto min-h-screen max-w-7xl px-6 py-10 sm:px-10">
      <BrokenPipelineLab />
    </main>
  );
}
