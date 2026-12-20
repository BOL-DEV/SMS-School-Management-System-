"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { InlineLoadingState } from "@/components/ui/stitch-primitives";

export default function TeacherResultsRedirectPage() {
  const router = useRouter();

  useEffect(() => {
    router.replace("/teacher/subjects");
  }, [router]);

  return <InlineLoadingState label="Redirecting to My Subjects..." />;
}
