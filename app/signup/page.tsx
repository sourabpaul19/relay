import AuthForm from "@/components/AuthForm";

export const metadata = { title: "Start your free trial" };

export default async function SignupPage({ searchParams }: { searchParams: Promise<{ plan?: string }> }) {
  const { plan } = await searchParams;
  return <AuthForm mode="signup" plan={plan} />;
}
