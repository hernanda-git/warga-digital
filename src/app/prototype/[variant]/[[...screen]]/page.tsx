import { notFound } from "next/navigation";
import { requireAuth, fetchLandingProfile, fetchLandingArticles, fetchLandingJualan, fetchLandingJasa } from "@/app/landing/data";
import { fetchKasRtCommunityInfo, fetchKasRtHero, fetchKasRtPermissions, fetchKasRtCategories, fetchKasRtBlockNames, fetchKasRtTransactions } from "@/app/kas-rt/data";
import { isVariant, isScreen } from "../../design";
import { loadPrototypeIpl } from "../../data";
import { PrototypeShell, HomeView, IplView, KasView, MarketView } from "../../views";

type Props = {
  params: Promise<{ variant: string; screen?: string[] }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

function textParam(value: string | string[] | undefined) { return typeof value === "string" ? value : ""; }
function dateParam(value: string | string[] | undefined) {
  const date = textParam(value);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return "";
  const parsed = new Date(date+"T00:00:00Z");
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0,10) === date ? date : "";
}

export default async function PrototypePage({ params, searchParams }: Props) {
  const session = await requireAuth();
  const { variant, screen: segments = [] } = await params;
  const screen = segments[0] ?? "";
  if (!isVariant(variant) || segments.length > 1 || !isScreen(screen)) notFound();
  const community = await fetchKasRtCommunityInfo();
  let content: React.ReactNode;
  let query = "";
  if (screen === "ipl") {
    content = <IplView variant={variant} data={await loadPrototypeIpl(session.userId)}/>;
  } else if (screen === "kas-rt") {
    const raw = await searchParams;
    const [categories, blocks, permissions, hero] = await Promise.all([fetchKasRtCategories(), fetchKasRtBlockNames(), fetchKasRtPermissions(session.userId), fetchKasRtHero()]);
    const type = textParam(raw.type);
    const filters = {
      type: type === "income" || type === "expense" ? type : "all",
      category: categories.find(c=>c.name===raw.category)?.name ?? "",
      block: blocks.find(b=>b===raw.block) ?? "",
      startDate: dateParam(raw.startDate), endDate: dateParam(raw.endDate),
    };
    query = "?" + new URLSearchParams(filters).toString();
    const { transactions, total } = await fetchKasRtTransactions({typeFilter: filters.type, categoryFilter: filters.category, blockFilter: filters.block, startDate: filters.startDate, endDate: filters.endDate});
    content = <KasView variant={variant} hero={hero} transactions={transactions} total={total} categories={categories} blocks={blocks} filters={filters} canSubmit={permissions.canSubmitTransaction}/>;
  } else if (screen === "market") {
    const [goods, services] = await Promise.all([fetchLandingJualan(session.userId), fetchLandingJasa(session.userId)]);
    content = <MarketView variant={variant} goods={goods} services={services}/>;
  } else {
    const [{ headerProfile }, { articles, error }, goods, services, ipl, hero, permissions] = await Promise.all([
      fetchLandingProfile(session.userId), fetchLandingArticles(), fetchLandingJualan(session.userId), fetchLandingJasa(session.userId), loadPrototypeIpl(session.userId), fetchKasRtHero(), fetchKasRtPermissions(session.userId),
    ]);
    content = <HomeView variant={variant} profile={headerProfile} community={community} ipl={ipl} hero={hero} articles={articles} articleError={error} goods={goods} services={services} canSubmit={permissions.canSubmitTransaction}/>;
  }
  return <PrototypeShell variant={variant} screen={screen} community={community} query={query}>{content}</PrototypeShell>;
}
