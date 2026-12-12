import { notFound } from "next/navigation";
import { PersonaView, type SpecBits } from "@/components/site/PersonaView";
import { HUB, INDONESIAN_LAW, hubPersona } from "@/lib/site";
import lawSpec from "@/public/hub/indonesian-law/spec.json";

export function generateStaticParams() {
  return HUB.map((p) => ({ id: p.id }));
}

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const p = hubPersona((await params).id);
  return p ? { title: `${p.name} · Hub`, description: p.tagline } : {};
}

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const p = hubPersona((await params).id);
  if (!p) notFound();
  // Only what the card shows crosses to the browser, not the 24 KB spec.
  const spec: SpecBits | undefined =
    p.id === "indonesian-law"
      ? {
          role: lawSpec.role,
          description: lawSpec.description,
          tone: lawSpec.tone,
          expertise: lawSpec.expertise,
          boundaries: lawSpec.boundaries,
          rules: lawSpec.retrieve.rules.length,
          units: INDONESIAN_LAW.report.units,
          sources: INDONESIAN_LAW.report.sources,
        }
      : undefined;
  return <PersonaView p={p} spec={spec} />;
}
