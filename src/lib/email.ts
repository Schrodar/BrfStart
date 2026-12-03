/**
 * =============================================================================
 * E-POST – via Resend, från en avsändaradress som alla föreningar delar
 * =============================================================================
 * Varje sajt skickar från samma adress på JnM:s domän, med föreningens namn
 * som avsändarnamn:
 *
 *   "Brf Ekbacken" <notiser@byjnm.se>
 *
 * Därför behövs ingen domän per förening: inga DNS-poster hos kunden och inget
 * tak för antalet domäner hos Resend. Värdena är desamma i alla deployer och
 * kan ligga som delade variabler i Coolify:
 *
 *   RESEND_API_KEY – en nyckel med bara sändbehörighet räcker
 *   EMAIL_FROM     – bara adressen, t.ex. notiser@byjnm.se, på en domän som är
 *                    verifierad i Resend. Namnet blir föreningens.
 *
 * Saknas någon av dem går inget mejl iväg, och lokalt skrivs mejlet till
 * konsolen i stället. Inget kastas: en felanmälan sparas även när mejlet inte
 * går iväg.
 *
 * De boende har lägenhetens konto utan e-post, så sajten mejlar aldrig dem:
 * styrelsens svar och nya statusar syns på Mina sidor. Det enda mejlet går
 * till styrelsen, när en felanmälan kommer in.
 */

import { siteConfig } from "@/config/siteConfig";
import { getAssociationProfile } from "@/lib/data";
import { getCurrentAssociation } from "@/lib/tenant";

export type EmailResult = "sent" | "disabled" | "failed";

export interface EmailMessage {
  to: string;
  subject: string;
  text: string;
  html: string;
  /** Svar på mejlet går hit. Utan den går svaret till avsändaradressen. */
  replyTo?: string;
  /** Vad mejlet gäller, t.ex. "felanmalan". Blir en tagg i Resend. */
  kind: string;
}

/** Resends API. RESEND_API_URL pekar om anropet till en lokal mottagare i test. */
function resendEndpoint(): string {
  const base = process.env.RESEND_API_URL || "https://api.resend.com";
  return `${base.replace(/\/+$/, "")}/emails`;
}

/** Adressen i EMAIL_FROM, även om värdet är skrivet som "Namn <adress>". */
export function senderAddress(value: string | undefined): string {
  const inBrackets = value?.match(/<([^<>\s]+@[^<>\s]+)>/);
  return (inBrackets ? inBrackets[1] : (value ?? "")).trim();
}

/**
 * Avsändaren med föreningens namn, t.ex. "Brf Ekbacken" <notiser@byjnm.se>.
 * Namnet står inom citattecken så att kommatecken fungerar. Tecken som kan
 * bryta rubriken (citattecken, radbrytningar och vinkelparenteser) tas bort.
 */
export function formatSender(name: string, address: string): string {
  const clean = name
    .replace(/["\\]/g, "")
    .replace(/[\r\n<>]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80);
  return clean ? `"${clean}" <${address}>` : address;
}

/** Resends taggar tar bara a–z, A–Z, 0–9, _ och -. */
function tagValue(value: string): string {
  return value.replace(/[^A-Za-z0-9_-]/g, "_").slice(0, 256) || "okand";
}

/**
 * Skickar ett mejl från föreningen. Fel loggas utan innehåll, eftersom mejlen
 * bär anmälarens namn, e-post och beskrivning.
 */
export async function sendEmail(message: EmailMessage): Promise<EmailResult> {
  if (!message.to) {
    console.warn(`[e-post] Ingen mottagare för "${message.kind}".`);
    return "disabled";
  }

  const apiKey = process.env.RESEND_API_KEY;
  const address = senderAddress(process.env.EMAIL_FROM);
  if (!apiKey || !address) {
    if (process.env.NODE_ENV === "production") {
      console.warn(
        `[e-post] RESEND_API_KEY eller EMAIL_FROM saknas – "${message.kind}" skickades inte.`,
      );
    } else {
      console.info(
        `[e-post avstängd] Till: ${message.to}\nÄmne: ${message.subject}\n${message.text}\n`,
      );
    }
    return "disabled";
  }

  const association = await getCurrentAssociation();
  try {
    const response = await fetch(resendEndpoint(), {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: formatSender(association.shortName || association.name, address),
        to: [message.to],
        subject: message.subject,
        text: message.text,
        html: message.html,
        ...(message.replyTo ? { reply_to: message.replyTo } : {}),
        tags: [
          { name: "forening", value: tagValue(association.slug) },
          { name: "typ", value: tagValue(message.kind) },
        ],
      }),
    });
    if (!response.ok) {
      console.error(
        `[e-post] "${message.kind}" kunde inte skickas: HTTP ${response.status}`,
      );
      return "failed";
    }
    return "sent";
  } catch (error) {
    console.error(
      `[e-post] "${message.kind}" kunde inte skickas:`,
      (error as Error).message,
    );
    return "failed";
  }
}

// ---------------------------------------------------------------------------
// Felanmälan till styrelsen
// ---------------------------------------------------------------------------

const escapeHtml = (value: string) =>
  value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

/** Ämnesraden får inga radbrytningar. */
const oneLine = (value: string) => value.replace(/\s+/g, " ").trim();

export interface MaintenanceNotice {
  /** Löpnumret, t.ex. 14. null för ärenden från före numreringen. */
  number: number | null;
  category: string;
  location: string;
  description: string;
  /** Anmälarens namn, eller lägenheten om hen var inloggad med lägenhetens konto. */
  name: string;
  /** Anmälarens e-post. Tom för lägenhetens konto – då svarar styrelsen på Mina sidor. */
  email: string;
}

/** Ämne, text och HTML till styrelsen om en ny felanmälan. Exporteras för test. */
export function maintenanceContent(
  notice: MaintenanceNotice,
  associationName: string,
  adminUrl: string | null,
) {
  const reference = notice.number != null ? ` #${notice.number}` : "";
  const subject = oneLine(`Ny felanmälan${reference}: ${notice.category}`);
  const reporter = notice.name || "Anonym anmälare";
  const replyNote = notice.email
    ? "Svara på mejlet så går svaret direkt till anmälaren."
    : "Anmälaren följer ärendet under Mina sidor. Svara genom att uppdatera ärendet i adminpanelen – ett svar på det här mejlet når inte anmälaren.";
  const fields: [string, string][] = [
    ["Kategori", notice.category],
    ["Plats", notice.location],
    ["Anmäld av", reporter],
    ...(notice.email ? [["E-post", notice.email] as [string, string]] : []),
  ];

  const text = [
    "En ny felanmälan har kommit in via hemsidan.",
    "",
    ...(notice.number != null ? [`Ärende: #${notice.number}`] : []),
    ...fields.map(([label, value]) => `${label}: ${value}`),
    "",
    "Beskrivning:",
    notice.description,
    "",
    adminUrl
      ? `Hantera ärendet i adminpanelen: ${adminUrl}`
      : "Logga in i adminpanelen för att hantera ärendet.",
    "",
    replyNote,
  ].join("\n");

  const row = ([label, value]: [string, string]) =>
    `<tr><td style="padding:4px 16px 4px 0;color:#5b6b64;white-space:nowrap;vertical-align:top">${label}</td><td style="padding:4px 0;overflow-wrap:anywhere">${escapeHtml(value)}</td></tr>`;
  const button = adminUrl
    ? `<p style="margin:0 0 20px"><a href="${escapeHtml(adminUrl)}" style="display:inline-block;background:#22543d;color:#ffffff;text-decoration:none;padding:12px 20px;border-radius:8px;font-weight:bold">Öppna felanmälningarna</a></p>`
    : `<p style="margin:0 0 20px">Logga in i adminpanelen för att hantera ärendet.</p>`;
  const html = `<!doctype html>
<html lang="sv"><body style="margin:0;padding:24px;background:#f6f7f6;font-family:Arial,Helvetica,sans-serif;color:#10221b">
  <div style="max-width:560px;margin:0 auto;background:#ffffff;border-radius:12px;padding:28px">
    <p style="margin:0 0 4px;font-size:13px;color:#5b6b64">${escapeHtml(associationName)} · felanmälan via hemsidan</p>
    <h1 style="margin:0 0 16px;font-size:20px;line-height:1.3">${escapeHtml(subject)}</h1>
    <table style="border-collapse:collapse;font-size:14px;margin:0 0 16px">
      ${fields.map(row).join("\n      ")}
    </table>
    <p style="margin:0 0 6px;font-size:13px;color:#5b6b64">Beskrivning</p>
    <p style="margin:0 0 20px;white-space:pre-wrap;line-height:1.5">${escapeHtml(notice.description)}</p>
    ${button}
    <p style="margin:0;font-size:13px;color:#5b6b64">${escapeHtml(replyNote)}</p>
  </div>
</body></html>`;

  return { subject, text, html };
}

/** Länk till en sida på sajten, eller null om sajtens adress inte går att tolka. */
function siteLink(path: string): string | null {
  try {
    return new URL(path, siteConfig.seo.siteUrl).toString();
  } catch {
    return null;
  }
}

/**
 * Aviserar styrelsen om en ny felanmälan. Mottagare är föreningens e-post
 * (Admin → Föreningsinfo → Namn och kontakt), om inte ADMIN_NOTIFICATION_EMAIL
 * pekar ut en annan adress. Har anmälaren lämnat sin e-post blir den
 * svarsadress. Kastar aldrig – ärendet är redan sparat.
 */
export async function notifyMaintenance(
  notice: MaintenanceNotice,
): Promise<EmailResult> {
  try {
    const profile = await getAssociationProfile();
    return await sendEmail({
      to: process.env.ADMIN_NOTIFICATION_EMAIL || profile.contactEmail,
      kind: "felanmalan",
      replyTo: notice.email || undefined,
      ...maintenanceContent(
        notice,
        profile.shortName || profile.name,
        siteLink("/admin/felanmalningar"),
      ),
    });
  } catch (error) {
    console.error(
      "[e-post] Felanmälan kunde inte aviseras:",
      (error as Error).message,
    );
    return "failed";
  }
}
