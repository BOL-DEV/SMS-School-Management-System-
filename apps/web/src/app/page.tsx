import { PlatformLanding } from "@/components/platform-landing";
import { SchoolLoginPortal } from "@/components/school-login-portal";
import { fetchServerHostContext } from "@/lib/host-context.server";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const hostContext = await fetchServerHostContext();

  if (hostContext?.organizationId) {
    return <SchoolLoginPortal initialHostContext={hostContext} />;
  }

  return <PlatformLanding initialHostContext={hostContext} />;
}
