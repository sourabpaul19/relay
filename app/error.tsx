"use client";
import { AuthShell } from "@/components/AuthForm";
import ErrorCard from "@/components/ErrorCard";

export default function PageError({ error, retry }: { error: unknown; retry: () => void }) {
  return (
    <AuthShell>
      <ErrorCard error={error} retry={retry} />
    </AuthShell>
  );
}
