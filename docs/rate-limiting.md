# Delad begränsning av försök

De skyddade server actions reserverar ett försök innan autentisering,
databasarbete eller e-postutskick. Alla försök räknas, även lyckade. Två
räknare (besökare och hela scopet) kontrolleras och ökas i ett enda atomiskt
Redis `EVAL`. Ett separat kontrollanrop följt av en senare ökning används inte.
Det gör att samma budget gäller över flera processer och containeromstarter.

| Projekt/action | Per besökare | Totalt per namespace och scope | Fönster |
| --- | ---: | ---: | --- |
| BrfStart: login | 10 | 200 | 15 minuter |
| BrfStart: activation-code | 10 | 100 | 15 minuter |
| BrfStart: activation-invitation | 10 | 100 | 15 minuter |
| BrfStart: mfa (för serverstyrda MFA-actions som använder hjälparen) | 10 | 100 | 15 minuter |
| JohanIt: contact | 5 | 30 | 1 timme |
| JohanIt: support | 5 | 30 | 1 timme |

Fönstret börjar vid räknarens första accepterade försök. Nekade försök flyttar
inte sluttiden och skapar inga nya besökarnycklar. Det är ett fast fönster,
inte en glidande gräns: trafik nära en fönstergräns kan använda slutet av ett
fönster och början av nästa. Nycklar får TTL; scopets totalbudget begränsar
hur många nya besökarnycklar som kan skapas. API:t validerar även scope,
namespace, heltalsgränser och maximalt ett dygns fönster. IP-adresser lagras
inte i klartext i nyckeln; hashing innebär dock inte anonymisering av IP-data.

## Runtimekonfiguration

Konfigurera manuellt i respektive applikations servermiljö, aldrig som
`NEXT_PUBLIC_*`, i klientkod eller formulärfält:

- `RATE_LIMIT_REDIS_REST_URL`: HTTPS-rotadressen till en Upstash-kompatibel
  Redis REST-tjänst, utan användaruppgifter, query, fragment eller kommandosökväg.
- `RATE_LIMIT_REDIS_REST_TOKEN`: hemlig skrivbehörig REST-token. Tjänsten måste
  tillåta `EVAL`, `GET`, `PTTL`, `INCR` och `PEXPIRE` för limiter-nycklarna.
- `RATE_LIMIT_NAMESPACE`: stabilt värde, 1–96 tecken, bokstäver/siffror först
  och därefter även `:`, `_`, `-`. Exempel `brf-exempelgarden-production` och
  `johanit-production`. Alla repliker för samma sajt ska använda samma värde.
  Olika föreningar/projekt/staging ska använda olika värden.
- `TRUSTED_CLIENT_IP_HEADER`: valfri uttryckligen betrodd proxyheader. Lämnas
  tom tills kraven nedan är verifierade. Tom eller ogiltig adress ger en
  gemensam `unknown`-identitet, så det skapas ingen klientstyrd reservnyckel.

Produktionsmiljön stoppar åtgärden om Redis saknas, svarar fel, ger ett
felaktigt protokollsvar eller inte svarar inom två sekunder. Användaren får
ett generiskt fel och ingen credential/IP/endpoint skrivs till loggen.
Timeout återförsöks inte automatiskt eftersom ett försök kan ha reserverats
innan svaret försvann. Inga räknare återställs efter lyckad autentisering.

För lokal utveckling kan `RATE_LIMIT_DEV_MEMORY_FALLBACK=true` uttryckligen
sättas tillsammans med `NODE_ENV=development` och giltigt namespace, endast
när både Redis-URL och token saknas. Minneskartan har högst 5 000 nycklar och
är endast lokal. Den används aldrig i produktion och aldrig som reserv när
en konfigurerad Redis-tjänst fallerar. Den är inte bevis för distribuerat skydd.

## Proxy och klientidentitet

Att en header heter `x-forwarded-for` eller `x-real-ip` gör den inte betrodd.
Inget av dessa namn används automatiskt. Innan en header konfigureras måste:

1. Den betrodda proxyn radera besökarens inkommande värde och sätta en enda
   verifierad IP-adress från den betrodda anslutningskedjan.
2. Applikationens port vara stängd för direkt trafik som går runt proxyn.
3. Spoofade headerförsök och eventuell CDN-kedja verifieras i driftsmiljön.

Koden avvisar listor, portar, zon-id och annat än giltig IPv4/IPv6 och använder
en gemensam okänd bucket. Olika stavningar av samma IPv6-adress normaliseras;
IPv4-mappad IPv6 delar bucket med motsvarande IPv4-adress. Att bara sätta
miljövariabeln utan proxyregler uppfyller inte tillitskravet.

## Manuell driftskontroll som återstår

- Skapa/configurera Redis-resursen och runtimevariablerna. Inga riktiga
  Redis-anrop eller resursändringar ingår i de isolerade testerna.
- Använd samma starkt konsistenta skrivendpoint för alla repliker och säkerställ
  att nycklar inte vräks före TTL; förlust/flush/eviction av räknare återställer
  annars budgeten. Justera resurser och övervaka tjänstens tillgänglighet.
- Kör Lua-kontraktet mot en separat testinstans med flera apprepliker: samtidiga
  anrop får inte överskrida gränsen, nekade försök får inte skicka e-post eller
  fortsätta auth, och gränsen ska släppa efter TTL. Testa också Redis-avbrott.
- Verifiera proxykraven ovan och rätt namespace per applikation före driftsättning.
- JohanIts inloggning/MFA anropar Supabase direkt från webbläsaren. Dess
  skydd måste verifieras hos Supabase (lösenords-, token-/OTP- och MFA-gränser,
  eventuellt CAPTCHA enligt vald inloggningsmetod). Inget klientbaserat
  limiter-skenlager har lagts till. Även BrfStarts Supabase-projekt har publika
  auth-endpoints, som inte skyddas av denna apps server-action-limiter.

## Lokala tester och bevisgräns

`node --test tests/rate-limit.test.mjs` kör faktisk TypeScript-kod i en
isolerad VM utan `.env`, databas eller nätverk. Testerna täcker samtidiga
anrop från två modulladdningar, totalbudget, namespace, scope, TTL-gränser,
spoofade headers, protokollfel, timeout och fail-closed. Redis är en mock av
det atomiska REST/EVAL-kontraktet; testerna exekverar inte Lua i riktig Redis.
JohanIts actiontester kontrollerar att nekad reservation hindrar e-post.

Begränsningen är applikationsskydd efter att Next har tagit emot/analyserat
anropet. Den ersätter inte Next.js säkerhetsfixar, en proxygräns för trafik
eller verifiering av den aktuella produktionsimagen.

Tekniska referenser:
[Redis atomiska Lua-skript](https://redis.io/docs/latest/develop/programmability/eval-intro/)
och [Upstash REST-kommandon i JSON](https://upstash.com/docs/redis/features/restapi).
