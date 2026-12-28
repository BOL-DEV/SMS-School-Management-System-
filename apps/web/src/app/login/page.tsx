import { SchoolLoginPortal } from "@/components/school-login-portal";
import { fetchServerHostContext } from "@/lib/host-context.server";

export const dynamic = "force-dynamic";

export default async function LoginPage() {
  const hostContext = await fetchServerHostContext();
  return <SchoolLoginPortal initialHostContext={hostContext} />;
}
