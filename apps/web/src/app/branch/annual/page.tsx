"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { InlineLoadingState } from "@/components/ui/stitch-primitives";

export default function BranchAnnualRedirectPage() {
  const router = useRouter();

  useEffect(() => {
    router.replace("/branch/reports");
  }, [router]);

  return (
    <div className="min-h-screen flex items-center justify-center p-6">
      <InlineLoadingState label="Redirecting to Reports & Portal..." />
    </div>
  );
}
