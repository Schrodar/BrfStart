# Säkerhetsändringar: JohanIt och generiskBrfSida

Slutkontroll: 3 december 2026. Detta dokument gäller endast dessa två projekt.
Ändringarna är lokala och inte driftsatta av Codex. Ingen databasmigrering,
schemaändring, produktionsskrivning eller verklig konto-/MFA-ändring har körts.
Andra pågående ändringar, bland annat BRF:s e-postarbete och rapportfiler,
har bevarats. Git-arbetskopiorna är inte automatiskt incheckade eller pushade.

## Ändrat efter överlämningen (4 december 2026, generiskBrfSida)

Beslutat av JnM efter testutrullningen av testföreningen:

- **Ingen Redis.** Spärren räknar misslyckade försök per konto i appens minne,
  och lyckade försök lämnas tillbaka. Den tidigare spärren räknade alla
  besökare som en utan betrodd IP-header, så en hel förening fick tio
  inloggningar per kvart. Se [rate-limiting.md](rate-limiting.md).
- **Tvåfaktor för styrelsen är en strömbrytare** (`adminMfa`), avslagen som
  standard. Med den påslagen gäller kraven på AAL2 nedan oförändrade.
- Brevets kod, inbjudningslänken och registreringen av tvåfaktor spärras inte;
  de går inte att gissa.
- JohanIt använder inte heller Redis. Dess kontakt- och supportformulär
  behåller den tidigare spärren i appens minne, och JohanIts övriga
  säkerhetsändringar är kvar. Avsnitt 2 nedan gäller inte längre.

## Klart i kod

- Next 16.4.6 och faktisk Sharp 0.35.6 behålls i båda projekten.
- Cross-spawn är uppdaterat till 7.1.2. BRF har också fått Zod 4.6.7,
  source-map-js 1.3.0 och övriga kompatibla transitiva säkerhetsfixar.
- Prisma/Client ligger kvar på 6.19.3. Endast dess configkedja har snäva overrides
  till deepmerge-ts 8.0.2 och effect 3.22.5. Faktisk configladdning och generering
  är kontrollerade. Ingen Prisma7-/databasmigration behövs för denna leverans.
- Båda har SHA256-verifierad projektlokal Node 22.23.5, installations-/körscript,
  engineskontroll och Dockerbas låst till samma patchversion och image-digest.
  Datorns globala Node har inte ändrats; använd projektets wrapper nedan.
- BRF:s DATABASE_URL går genom en BuildKit-secret, inte Docker ARG. JohanIt
  behöver fortfarande ingen databasanslutning vid Dockerbygget.
- Delad, atomisk Redis-begränsning finns för BRF:s login, aktivering och MFA
  samt JohanIts kontakt/support. Ingen implicit tillit till IP-headers.
- BRF:s brevkod gäller 14 dagar och förbrukas atomiskt en gång. Kod/inbjudan
  återöppnas inte efter ett oklart Auth-fel. Hushållskod kan inte återta admin.
- BRF:s personliga styrelseadmins kräver MFA/AAL2 och kvarvarande verifierad
  faktor. Äldre hushållsadmins får bara medlemsåtkomst; deras data är bevarade.
  JohanIts befintliga MFA-skydd är förstärkt med serverbekräftad faktor och
  felhantering som nekar åtkomst. Hushållsadresser avvisas vid personlig inbjudan.
- BRF:s fotouppladdning kontrollerar föreningen före lagring och vid dataskrivning.
  Nästlade foton filtreras per förening. Avvisad dataskrivning städar den nya filen
  i både admin- och medlemsflödet. Uppladdningsgränserna 5 MiB/6mb är bevarade.
- De tio tidigare lintfelen i BRF har åtgärdats utan att stänga av reglerna.
- BRF:s /tvafaktor ingår nu också i src/proxy.ts så att sessionsförnyelse kan
  skriva tillbaka auth-cookies på MFA-sidan. Riktad lint och ett nytt komplett
  produktionsbygge inklusive TypeScript är godkända efter korrigeringen.

## Lokalt verifierat

| Kontroll | generiskBrfSida | JohanIt |
| --- | --- | --- |
| npm audit, 3 december | 0 fynd | 0 fynd |
| Isolerade säkerhets-/kompatibilitetstester | 78 godkända | 34 godkända |
| Produktionsbygge med Node 22.23.5 | Godkänt, Turbopack, 47 genererade sidor | Godkänt, Turbopack, 26 genererade sidor |
| TypeScript i produktionsbygget | Godkänd | Godkänd |
| ESLint | 0 fel, 0 varningar | Saknar lintscript/ESLint |
| Runtimekontroll av installerat Next/native Sharp | Godkänd | Godkänd |
| Anonyma HTTP-anrop mot lokalt produktionsbygge | Start/login 200; MFA, medlem och admin skickar till login | Start/login 200; MFA och föreningsadmin skickar till login |
| Databasschema jämfört med Git | Oförändrat | Oförändrat |

Testerna använder verkliga funktioner med ersatta DB/Auth/Redis/storage-anrop.
De bevisar inte riktiga SQL-transaktioner, Supabase-MFA eller Lua på en Redisserver.
Bygget får läsa befintliga siddata; ingen migrering eller formulärsparning körs.
Docker saknas lokalt: Linux-image, byggsecret och produktionscontainer återstår.
JohanIt har inget lintscript eller installerad ESLint; lint är inte godkänt där.
Prismas varning om äldre package.json-konfiguration kvarstår, utan byggfel.
HTTP-kontrollen gjorde endast GET-anrop på loopback och stängde sedan servrarna.
Den gjordes före den sista kompletteringen av /tvafaktor i proxy-matchningen.
Första försöket med åtta sekunders tidsgräns avbröts; slutkontrollen ovan klarade
alla anrop med 25 sekunders tidsgräns. Ingen belastningsmätning har gjorts.

De två angivna Next-advisoriesna och leverantörens lista kontrollerades igen den
3 december. De angivna problemen är patchade i 16.4.1; senare publicerade
novemberadvisories kräver 16.4.5. Installerad 16.4.6 ligger över dessa gränser,
och Sharp som Next faktiskt laddar är 0.35.6 (kravet är minst 0.35.5).

## Förberedelser och kontrollerad produktionsväxling

### 1. Förbered en testförening och välj rätt testnivå

En ny föreningssida utan befintlig kund kan användas för vanliga funktionstester,
inklusive supportlänken från JohanIt. Använd en separat föreningsrad/slug, egen
testdomän, egna testkonton och endast testdata. Deployens ASSOCIATION_SLUG måste
peka på testföreningen. Lägg till dess slug och domän i JohanIts befintliga
ASSOCIATION_SITE_URLS utan att ersätta kundernas poster. Redis-namespace ska vara
unikt för testsajten. Testa öppning, rätt förening, supportlogg och avslut av
supportsessionen; utför endast avsedda ändringar i testföreningen.

Delad databas eller Supabase Auth innebär att testsajten delar infrastruktur med
produktion. Vanliga kontroller kan göras på de egna testkontona, men provocerade
Redis-/Auth-avbrott, globala inställningsändringar och samtidighets-/belastningstest
behöver separat miljö med egen databas, Auth och Redis. Kör inte återställnings-
eller formulärtester mot kundkonton. Den befintliga e-handelsdemon ersätter inte
testföreningen. Ingen schemaändring behövs för denna säkerhetsuppdatering.

### 2. Konfigurera delad försöksbegränsning

> Gäller inte längre (4 december 2026): inget av projekten använder Redis, se
> avsnittet "Ändrat efter överlämningen" ovan.

Skapa eller välj en Upstash-kompatibel Redis REST-instans med HTTPS och stöd för
EVAL, GET, PTTL, INCR och PEXPIRE. Använd en skrivbehörig server-token. Lägg i
Coolifys runtimevariabler för VARJE app/förening:

| Variabel | Vad du anger |
| --- | --- |
| RATE_LIMIT_REDIS_REST_URL | Tjänstens HTTPS-rotadress, utan extra kommandosökväg |
| RATE_LIMIT_REDIS_REST_TOKEN | Hemlig REST-token, aldrig NEXT_PUBLIC eller Git |
| RATE_LIMIT_NAMESPACE | Exempel johanit-production eller brf-minforening-production |
| TRUSTED_CLIENT_IP_HEADER | Först efter proxykontrollen nedan, exempel x-real-ip |

Alla repliker av samma sajt ska dela namespace; olika föreningar/projekt/testmiljöer
ska ha olika. Använd samma konsistenta skrivendpoint och en konfiguration som inte
vräker räknarna före TTL. Ingen utvecklingsfallback får aktiveras i produktion.

**Utan fungerande Redis stoppar koden login/aktivering/MFA i BRF och kontakt/support
i JohanIt. Lägg därför in konfigurationen före produktionsväxling.**

Verifiera i testmiljön att riktiga Lua-anrop räknas atomiskt över två instanser,
släpper efter TTL och stoppar fortsatt arbete om Redis inte är tillgängligt.
Detaljer och gränsvärden finns i [rate-limiting.md](rate-limiting.md).

### 3. Kontrollera proxy och Supabase

Projektens src/proxy.ts förnyar Supabase-sessioner och auth-cookies på utvalda
sidor. Serverns reverse proxy (exempelvis Coolifys Traefik) tar emot trafiken
före Next.js och behöver kontrolleras separat. Att ändra src/proxy.ts bevisar
inte att klient-IP kommer från en betrodd källa.

- Låt den betrodda proxyn radera besökarens inkommande IP-header och sätta en
  enda verifierad klient-IP. Verifiera eventuell CDN-kedja. Att bara ange
  TRUSTED_CLIENT_IP_HEADER gör inte en osanerad header betrodd.
- Blockera direkt åtkomst till appens port utanför proxyns interna nät.
- Testa spoofade headers i testmiljön. Tom/ogiltig header ger gemensam unknown-
  bucket, vilket begränsar alla dessa besökare tillsammans.
- Kontrollera rätt Supabase-projekts TOTP enrollment/verification och
  Authentication > Rate Limits. JohanIts browserlogin/MFA och båda projektens
  publika Supabase-endpoints skyddas inte av appens Redis-wrapper.

### 4. Förbered personliga admins och slutför bytet vid driftsättning

Gör detta med verifierade personuppgifter och din behörighet i JohanIt/JnM:

1. Inventera äldre hushållsadmins under BRF:s Konton i supportläge.
2. Bekräfta ledamotens identitet och personliga e-post via en sedan tidigare
   känd kontaktväg. Bjud in personen till rätt förening från JohanIt.
3. Före växlingen: verifiera personlig inloggning och TOTP med separata testkonton
   i testmiljön. BRF:s nya /tvafaktor finns först med den nya koden. Bevara och
   kontrollera JnM:s fungerande MFA-/supportåtkomst som väg in under övergången.
4. Vid den kontrollerade växlingen i steg 6: låt de riktiga administratörerna
   slutföra sin personliga aktivering och TOTP-registrering. Kontrollera deras
   adminåtkomst innan övergången avslutas; behåll JnM-supporten tillgänglig.
5. Ta först därefter bort den gamla hushållsadminrollen under Konton. Detta gör
   hushållskontot till medlem; radera inte medlemskontot eller dess historik.

**Gamla hushållsadmins förlorar adminåtkomst direkt när den nya koden driftsätts.**
Äldre brev omfattas också av 14-dagarsgränsen. Informera föreningen och utfärda
nya brev efter kontroll vid behov, inte automatiskt till alla.

Vid glömt lösenord utfärdar JnM en ny engångskod eller personlig återställningslänk
efter identitetskontroll. --reset i admin:invite är en operatörsåtgärd och har
inte körts. MFA tas inte bort av lösenordsbyte. Borttappad faktor kräver separat
verifiering och behörig operatör i Supabase. Gamla JWT kan leva till expiration.
Se BRF:s [auth-security-rollout.md](../../generiskBrfSida/docs/auth-security-rollout.md)
för kommandon och fullständig återställningsordning.

### 5. Konfigurera BRF:s bygghemlighet

I Coolify för generiskBrfSida: använd Docker BuildKit secrets för DATABASE_URL,
med secret-id exakt DATABASE_URL. Ta bort hanteringen som vanligt build-argument.
Behåll DATABASE_URL som separat runtimevariabel med runtimekontots rättigheter.

Detta fungerar med flera föreningar och användarkonton i samma databas. Secret-
mounten ändrar hur anslutningssträngen tillförs vid bygget; ASSOCIATION_SLUG och
applikationens associationId-filter väljer fortfarande föreningen. Byggkontot
är en teknisk PostgreSQL-roll och är separat från personers Auth-konton. En
läsbehörig roll ger inte automatiskt isolering mellan föreningars databasrader.

Använd en separat databasidentitet med endast de läsrättigheter som förrenderingen
behöver för byggsecret. Låt databasansvarig avgränsa rättigheterna; ingen roll eller
GRANT har skapats av Codex. En vanlig Build Variable ersätter inte secret-mounten.
Om din Coolify-version saknar stöd: uppdatera byggvägen eller använd Docker CLI:

```sh
docker build --secret id=DATABASE_URL,env=DATABASE_URL [övriga publika byggargument] .
```

Variabeln ska komma från byggsystemets hemlighetshantering, inte stå i kommandot
eller sparas i repot. Behåll ASSOCIATION_SLUG och NEXT_PUBLIC-värden vid bygget.
JohanIt behöver endast sina befintliga publika byggvariabler, ingen DB-build-secret.
Granska äldre byggloggar/cache/metadata. Rotera uppgifter om exponering konstateras;
den nya Dockerfilen rensar inte historiska artefakter.

### 6. Verifiera flöden och driftsätt

Med egna testkonton i testföreningen: kontrollera personlig admin med AAL1/AAL2, felaktig MFA,
avbryt/utloggning, spärrat konto, hushållskodens utgång/återanvändning och
återställning. Kontrollera supportlogg, medlems-/adminformulär, tillåtna och
nekade uppladdningar samt ett försök mellan testföreningar. Kontrollera också
JohanIts bilder och 3D-vyer. Kör inga överbelastningsförsök mot produktion.

Granska och checka in/pusha de avsedda ändringarna i båda reporna. Undvik att
av misstag ta med andra pågående ändringar/rapporter. Kör nytt Dockerbygge och
redeploy i Coolify för varje berörd sajt; enbart omstart av gammal image räcker inte.
Bygg en app i taget på den lilla VPS:en. Kör inga db:push/db:migrate/db:deploy,
seed- eller schema:sync-kommandon som del av den här säkerhetsuppdateringen.
Samordna BRF-växlingen med de personliga administratörerna och slutför deras
MFA-registrering enligt steg 4. JnM-supporten ska finnas kvar under hela övergången.

I VARJE ny körande containers terminal:

```sh
node /app/verify-runtime.mjs
```

Förväntat: Node 22.23.5, Next 16.4.6, sharpLoadedByNext 0.35.6 och valid: true.
Verifiera också image/revision, healthcheck och startlogg. Först då kan den
driftsatta container-versionen markeras verifierad. Spara resultaten utan
nycklar, återställningslänkar, QR-koder eller andra hemligheter.

## Köra lokala kontroller igen

Från respektive projekt i PowerShell, med redan installerad .tools-runtime:

```powershell
.\scripts\with-node.ps1 npm run test:security
.\scripts\with-node.ps1 npm run typecheck
.\scripts\with-node.ps1 npm audit
.\scripts\with-node.ps1 npm run build
.\scripts\with-node.ps1 node scripts/verify-runtime.mjs
```

BRF har även `.\scripts\with-node.ps1 npm run lint`. En ny maskin installerar
runtime med scripts/install-node.ps1 och beroenden med wrappern plus npm ci.
Systemets globala Node kan fortfarande visa äldre version; wrappern använder
den verifierade projektlokala versionen och återställer PATH efter kommandot.

## Primärkällor för driftinställningarna

- [Next: Server Actions-DoS](https://github.com/vercel/next.js/security/advisories/GHSA-p3m5-59mp-jv5r)
- [Next/Sharp: bildoptimering](https://github.com/vercel/next.js/security/advisories/GHSA-2464-fhr4-w9xw)
- [Next: aktuella officiella advisories](https://github.com/vercel/next.js/security/advisories)
- [Coolify Dockerfile/bygghemligheter](https://coolify.io/docs/applications/builds/dockerfile)
- [Coolify miljövariabler](https://coolify.io/docs/applications/configuration/environment-variables)
- [Supabase TOTP](https://supabase.com/docs/guides/auth/auth-mfa/totp)
- [Supabase rate limits](https://supabase.com/docs/guides/auth/rate-limits)
- [Redis REST API](https://upstash.com/docs/redis/features/restapi)
- [Node novemberfixar](https://nodejs.org/en/blog/vulnerability/november-2026-security-releases)
