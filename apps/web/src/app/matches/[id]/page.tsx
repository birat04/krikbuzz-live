import { MatchDashboard } from "../../../components/MatchDashboard";

export default async function MatchDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <MatchDashboard matchId={id} />;
}
