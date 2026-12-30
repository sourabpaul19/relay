import { VerifyEmailForm } from "@/components/AccountForms";

export const metadata = { title: "Confirm your email", robots: { index: false } };

export default async function Page({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const { token = "" } = await searchParams;
  return <VerifyEmailForm token={token} />;
}
