import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { adminMfaSatisfied, getCurrentUser } from "@/lib/auth";
import { Card, CardBody, Container, Section } from "@/components/ui";
import { MfaForm } from "./mfa-form";

export const metadata: Metadata = {
  title: "Tvåfaktor för styrelsen",
  robots: { index: false, follow: false },
};

export default async function MfaPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/logga-in");
  if (user.status !== "approved") redirect("/logga-in");
  if (user.role !== "admin") redirect("/medlem");
  // Klart här när tvåfaktorn är gjord – eller när föreningen inte kräver den.
  if (await adminMfaSatisfied()) redirect("/admin");
  return (
    <Section>
      <Container className="max-w-md">
        <h1 className="title-page text-center">Tvåfaktor</h1>
        <Card className="mt-6"><CardBody><MfaForm /></CardBody></Card>
      </Container>
    </Section>
  );
}
