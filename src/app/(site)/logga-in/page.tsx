import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Card, CardBody, Container, Section } from "@/components/ui";
import { getSiteSettings } from "@/lib/site-settings";
import { getCurrentUser } from "@/lib/auth";
import { safeNextPath } from "@/lib/utils";
import { LoginForm } from "./login-form";

export const metadata: Metadata = {
  title: "Logga in",
};

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string }>;
}) {
  const [user, params, { terms, features }] = await Promise.all([
    getCurrentUser(),
    searchParams,
    getSiteSettings(),
  ]);
  // requireAdmin/requireApprovedMember skickar hit med ?next=<skyddad sida>.
  // Ett konto som inte är godkänt skickas inte vidare – då skulle det studsa
  // tillbaka hit från Mina sidor.
  const next = safeNextPath(params.next);
  if (user?.status === "approved") {
    if (user.role !== "admin") redirect(next ?? "/medlem");
    redirect(features.adminMfa ? "/tvafaktor" : next ?? "/admin");
  }

  return (
    <Section>
      <Container className="max-w-md">
        <h1 className="title-page text-center text-[2.5rem] sm:text-[3rem]">
          Logga in
        </h1>
        <p className="mt-2 text-center text-sm text-muted">
          För {terms.members} och styrelse i föreningen.
        </p>
        <Card className="mt-6">
          <CardBody>
            <LoginForm next={next} />
          </CardBody>
        </Card>
      </Container>
    </Section>
  );
}
