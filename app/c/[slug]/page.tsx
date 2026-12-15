import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { getCampaign } from "@/lib/queries";
import CampaignClient from "@/components/CampaignClient";

// QR campaign landing page — /c/<slug>. See QR_CAMPAIGN_FEATURE.md.
// Render per request: the page reads Supabase and shows a live countdown, so
// there is nothing useful to prerender at build time.
export const dynamic = "force-dynamic";

export async function generateMetadata(
  { params }: { params: { slug: string } }
): Promise<Metadata> {
  const campaign = await getCampaign(params.slug);
  if (!campaign) return { title: "Offer not found" };
  return {
    title: campaign.heading,
    description: campaign.subheading ?? undefined,
    openGraph: {
      title: campaign.heading,
      description: campaign.subheading ?? undefined,
      images: campaign.books[0]?.cover_url ? [campaign.books[0].cover_url] : undefined,
    },
  };
}

export default async function CampaignPage({ params }: { params: { slug: string } }) {
  const campaign = await getCampaign(params.slug);
  if (!campaign) notFound();
  return <CampaignClient campaign={campaign} />;
}
