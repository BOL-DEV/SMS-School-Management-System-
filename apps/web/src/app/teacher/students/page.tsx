"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { InlineLoadingState } from "@/components/ui/stitch-primitives";

export default function TeacherStudentsRedirectPage() {
  const router = useRouter();

  useEffect(() => {
    router.replace("/teacher/classes");
  }, [router]);

  return <InlineLoadingState label="Redirecting to My Class..." />;
}
