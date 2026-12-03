# Generisk BRF-sida

Boilerplate för bostadsrättsföreningars hemsidor. Forka repot, byt föreningens
uppgifter och färger, och du har en färdig sida med publik information,
medlemsområde och adminpanel där styrelsen sköter allt innehåll själv.

> **Status:** Databas (**Supabase Postgres via Prisma**) och inloggning
> (**Supabase Auth**) är inkopplade, filer (foton, planritningar, dokument)
> ligger i **Supabase Storage**, och e-post till styrelsen går via **Resend**
> från en avsändaradress som alla föreningar delar. Se
> [Backend-status](#backend-status).

## Teknik

- **Next.js 16** (App Router) + **React 19** + **TypeScript**
- **Tailwind CSS v4**
- **Prisma** mot **Supabase Postgres**
- **Supabase Auth** (@supabase/ssr) för inloggning
- **Zod** för formulärvalidering
- Server Actions för all datamutering
- **Supabase Storage** för lägenhetsfoton (publik) samt planritningar och
  föreningsdokument (privata, nås via signerade URL:er)
- **Multi-tenant**: delad databas, en deploy per förening (se nedan)
- **Resend** för e-post, från en avsändaradress som alla föreningar delar (se
  [E-post](#e-post))

## Kom igång

```bash
npm install
```

Skapa `.env` (databas + vilken förening deployen gäller – se [Multi-tenant](#multi-tenant)):

```bash
DATABASE_URL="postgresql://…pooler.supabase.com:6543/postgres?pgbouncer=true"
DIRECT_URL="postgresql://…pooler.supabase.com:5432/postgres"
ASSOCIATION_SLUG="brf-min-forening"
```

Skapa `.env.local` med Supabase Auth-nycklarna (**Settings → API**):

```bash
NEXT_PUBLIC_SUPABASE_URL="https://<ref>.supabase.co"
NEXT_PUBLIC_SUPABASE_ANON_KEY="sb_publishable_…"   # publik
SUPABASE_SERVICE_ROLE_KEY="sb_secret_…"            # hemlig, endast server
```

Sätt upp buckets, tabeller och föreningen (med demoinnehåll), starta sedan:

```bash
npm run storage:setup   # Storage-buckets (en gång per projekt)
npm run db:push         # skapar tabellerna
npm run db:seed         # skapar föreningen (ASSOCIATION_SLUG) + demoinnehåll
npm run dev
```

Öppna http://localhost:3000.

> **Windows-tips:** stoppa dev-servern innan `npm run build`/`prisma generate` –
> annars låser den Prismas query-engine (`EPERM`-fel).

### Konton och inloggning

Inloggning sker med **Supabase Auth**. Det finns ingen registrering och inget
godkännande.

- **De boende** har ett konto per lägenhet, utan namn och e-post. JnM lägger
  upp husen och lägenheterna i föreningens adminpanel via supportläget
  (Fastigheten → Hus och lägenheter) och skapar en kod per lägenhet. Breven
  skrivs ut direkt från sidan, ett per brevlåda. Koderna visas bara då – bara
  deras hash sparas.
- Koden löses in på `/aktivera`: den boende väljer ett lösenord och
  lägenhetens konto skapas. Sedan loggar man in med **lägenhetsnummer och
  lösenord**. Koden gäller **en gång i 14 dagar** och förbrukas atomiskt före
  kontoändringen. Den återöppnas inte efter ett Auth-/databasfel; JnM behöver
  först kontrollera utfallet. Koden går inte att gissa och spärras därför inte.
- **Tappad kod eller glömt lösenord:** JnM kontrollerar mottagaren och utfärdar
  en ny engångskod på lägenhetens sida eller under Konton. Den gamla slutar
  gälla och det nya brevet går genom föreningens kontrollerade distributionsväg.
  Personliga konton, spärrade konton och äldre hushållsadmins återställs separat.
- **Ägarbyte:** kontot raderas så att säljaren loggas ut, annonsen rensas och
  koden slutar gälla. JnM gör det på lägenhetens sida och skriver ut köparens
  brev. Styrelsens "Försäljningen är klar" under Till salu gör samma sak, och
  köparens brev kommer sedan från JnM.
- **Styrelsen** använder personliga konton med e-post. Hushållskonton kan inte
  längre få adminbehörighet; gamla adminrader behålls men ger endast
  medlemsåtkomst. Ordna en personlig inbjudan och kontrollera inloggningen
  innan den gamla rollen tas bort under Konton.
- **Tvåfaktor för styrelsen** är en strömbrytare (`adminMfa`), avslagen som
  standard. JnM slår på den per förening i plattformspanelen. Då krävs en kod
  från en autentiseringsapp (AAL2) före adminpanelen och styrelsens dokument,
  och `/tvafaktor` ger registrering, kodkontroll och avbryt/utloggning.
- **Spärr:** inloggning och tvåfaktor tillåter 10 respektive 5 misslyckade
  försök per konto och kvart. Lyckade försök räknas inte. Räknarna ligger i
  appens minne, se [spärren](docs/rate-limiting.md).
- **Ny personlig admin:** JnM verifierar personen och bjuder in från JnM-panelen
  eller med följande reservkommando, som inte ska köras utan identitetskontroll:

  ```bash
  npm run admin:invite -- brf-min-forening din@epost.se https://min-forening.se "Ditt Namn"
  ```

  Skriptet skriver ut en engångslänk till föreningens `/aktivera`. Där väljer
  personen sitt lösenord, och först då skapas kontot och admin-raden. Med
  strömbrytaren för tvåfaktor krävs sedan MFA före adminåtkomst. För en
  befintlig personlig admin används `--reset` efter identitetskontroll.
  Lösenordsåterställning tar aldrig bort MFA.

Se [införande, återställning och testmiljökontroller](docs/auth-security-rollout.md)
för övergången, gamla brev, sessioners kvarvarande JWT-livslängd och manuella steg.

Sajten mejlar aldrig de boende: styrelsens svar och nya statusar syns på Mina
sidor. Det enda mejlet går till styrelsen när en felanmälan kommer in (se
[E-post](#e-post)).

**Supportläget** öppnas med en engångslänk från JnM-panelen, eller med
`npm run support:link -- <slug> <plattformsadmin-e-post> <sajtens-adress>`.
Hus, lägenheter och koder finns bara där. Allt som ändras under
supportläget syns för styrelsen i Admin → Supportlogg.

**Övergång från registreringen:** gamla personliga boendekonton kan fortfarande
logga in med e-post. En hushållskod får inte radera eller ta över ett sådant
konto. JnM behöver kontrollera ägarskap och planera övergången separat; inga
städscript eller dataändringar ingår automatiskt i säkerhetsuppdateringen.

> Obs: seed-datans konton är enbart visningsdata – för att logga in krävs ett
> riktigt konto i Supabase Auth.

## Multi-tenant

Flera föreningar delar **samma databas** men har **helt isolerad data**. Modellen
är **en deploy per förening**: varje deploy har egen domän och egen branding
(logotyp och färger), men samma `DATABASE_URL`. `ASSOCIATION_SLUG` i `.env` avgör
vilken förening deployen gäller. Föreningens namn, adress och kontaktuppgifter
ligger på föreningsraden i databasen och redigeras av styrelsen i adminpanelen.

Isoleringen sköts centralt av `src/lib/tenant.ts`: `getTenantDb()` ger en
Prisma-klient som **automatiskt filtrerar alla läsningar på `associationId`** (och
sätter det vid skrivning). Sidor, komponenter och actions är omedvetna om tenancy.

Lägenheternas koder och konton följer samma isolering. En kod slås bara upp i
sin egen förening, och lägenhetsnumret vid inloggning söks bara bland den
egna föreningens lägenheter. Inloggningskontona i Supabase Auth delas av alla
föreningar, så lägenhetens interna adress bygger på lägenhetens id, som är
unikt i hela databasen. En ny förening kräver alltså ingen egen databas,
inget eget Supabase-projekt och ingen mejltjänst.

Lägg till en ny förening (ny deploy):

```bash
npm run association:create -- <slug> "<Föreningens namn>"   # skapa tenant-raden
# en samfällighet: lägg till --typ samfallighet (se Föreningstyp nedan)
# sätt ASSOCIATION_SLUG=<slug> i den deployens .env
npm run admin:invite -- <slug> <admin-epost> <sajtens-adress>  # bjud in styrelse-admin
```

## Föreningstyp och strömbrytare

Samma kod gäller både bostadsrättsföreningar och samfällighetsföreningar.
Två fält på föreningsraden avgör vad sajten visar:

- **`Association.kind`** – typen, `brf` eller `samfallighet`. Den väljer orden
  (lägenhet/fastighet, hus/område, boende/medlemmar, se
  [`src/config/terms.ts`](src/config/terms.ts)), registrets form (våningar och
  Lantmäteriets nummer, eller områden och fastighetsbeteckning), faktasidorna
  och startvärdena för felanmälan.
- **`Association.features`** – strömbrytarna som avviker från typens standard,
  t.ex. `{"displays": false}`. Saknas en nyckel gäller standarden.

Brytarna och standardvärdena per typ står i
[`src/config/features.ts`](src/config/features.ts):

| Brytare | Funktion | BRF | Samfällighet |
|---|---|:---:|:---:|
| `listings` | Till salu, och Sälja bostaden på Mina sidor | på | av |
| `displays` | Digitala trapphustavlor | på | av |
| `floorPlans` | Planritningar, och Min lägenhet på Mina sidor | på | av |
| `brokerPage` | För mäklare | på | av |
| `keyFigures` | Bostadsrätternas nyckeltal | på | av |
| `faq` | Vanliga frågor | på | på |
| `adminMfa` | Tvåfaktor för styrelsen: kod från autentiseringsapp före adminpanelen | av | av |

**Typen och brytarna ändras av JnM i plattformspanelen** (JohanIt, föreningens
sida). Admin, Mina sidor och tavlornas API följer ändringen direkt. De publika
sidorna ligger i cachen och byggs om inom tio minuter (`revalidate` i
root-layouten).

En avstängd funktion har varken flikar, länkar eller sidor:

- Varje sida som hör till funktionen anropar `requireFeature()` och ger 404.
  Sidan kontrollerar själv, inte bara layouten (se `3b70ed7`).
- Varje server action anropar `assertFeature()`.
- Menyerna byggs av `buildNavGroups(settings)` i
  [`src/config/site.ts`](src/config/site.ts).

I koden läses typ, ord och brytare med `getSiteSettings()`
([`src/lib/site-settings.ts`](src/lib/site-settings.ts)) på servern och med
`useTerms()` / `useFeatures()` i klientkomponenter.

**En ny brytare:** lägg till nyckeln i `FEATURES` med namn, beskrivning och
standardvärde per typ, och kontrollera den på sidorna och i actions enligt ovan.
Ingen schemaändring behövs. Kör sedan `npm run schema:sync` i JohanIt, som
kopierar katalogen dit.

## Styrelsearbetet (BrfApp)

Tabellerna för ärenden, möten, protokoll och kontakter (`BoardMatter`,
`Meeting`, `AgendaItem`, `Contact` m.fl.) används av BrfApi i
[Schrodar/BrfApp](https://github.com/Schrodar/BrfApp). Både styrelseappen och
hemsidans admin går via API:t. Schemat ägs ändå här, som allt annat.

- Dokument kan ha synligheten **Bara styrelsen** (`board`). De syns bara i
  admin och kan bara laddas ner av godkänd admin. Justerade protokoll hamnar
  där.
- `npm run contacts:migrate` flyttar underleverantörerna från
  felanmälningskategorierna till kontaktregistret. Utan `--bekrafta` visar det
  bara vad som skulle hända. Körs när adminvyn har bytt till registret.

**Ordningen vid schemaändringar.** Prisma läser alla kolumner i varje fråga, så
kod med en ny kolumn på en befintlig tabell (t.ex. `Association.brandColor`)
kraschar mot en databas som saknar den. Därför:

1. `db push` mot testprojektet, och prova lokalt.
2. `db push` mot den riktiga databasen. Ändringar som bara lägger till tabeller
   och kolumner påverkar inte sajterna som redan kör.
3. Först därefter: deploya BrfStart och synka schemat i JohanIt och BrfApp.

## E-post

Sajten skickar ett enda slags mejl: en avisering till styrelsen när en
felanmälan kommer in. De boende får aldrig mejl. Koden finns i
[`src/lib/email.ts`](src/lib/email.ts).

- **En avsändare för alla föreningar.** Alla sajter skickar via samma
  Resend-konto och från samma adress på JnM:s domän. Föreningens namn
  (kortnamnet, annars hela namnet) blir avsändarnamn:
  `"Brf Ekbacken" <notiser@byjnm.se>`. Ingen förening behöver en egen domän i
  Resend, och ingen kund behöver lägga in DNS-poster.
- **Mottagare.** Mejlet går till föreningens e-post under Admin → Föreningsinfo
  → Namn och kontakt. `ADMIN_NOTIFICATION_EMAIL` går före, om styrelsen vill ha
  aviseringarna någon annanstans.
- **Svar.** Har anmälaren lämnat sin e-post blir den svarsadress, så att
  styrelsen kan svara direkt i mejlet. Lägenhetens konto har ingen e-post. Då
  svarar styrelsen genom att uppdatera ärendet, och anmälaren ser svaret under
  Mina sidor.
- **Innehåll.** Ärendenummer, kategori, plats, anmälare, beskrivning och en
  länk till Admin → Felanmälningar. Länken byggs från `NEXT_PUBLIC_SITE_URL`.
- **Taggar.** Varje mejl får taggarna `forening=<slug>` och `typ=felanmalan`,
  så att loggen i Resend kan filtreras per förening.

Värdena är desamma i alla deployer. Lägg dem gärna som delade variabler i
Coolify, så att en ny förening får dem direkt:

| Variabel | Värde |
|---|---|
| `RESEND_API_KEY` | En nyckel med bara sändbehörighet |
| `EMAIL_FROM` | Bara adressen, t.ex. `notiser@byjnm.se`, på en domän som är verifierad i Resend. Namnet blir föreningens. |

Saknas någon av dem skickas inget, och lokalt skrivs mejlet till konsolen i
stället. Ett mejl som inte går iväg stoppar aldrig en felanmälan: ärendet
sparas ändå, och felet loggas utan innehåll. `RESEND_API_URL` skickar anropet
till en lokal mottagare och används bara i test.

## Drift (Coolify på egen VPS)

Varje förening är en egen applikation i Coolify, byggd från repot med
[`Dockerfile`](Dockerfile) (build pack: Dockerfile, port 3000). Imagen kör
Next.js fristående server (`output: "standalone"`).

Miljövariabler per förening (se `.env.example`):

| Variabel | Vid bygget | Vid körning |
|---|:---:|:---:|
| `DATABASE_URL` | BuildKit-secret | ✓ |
| `ASSOCIATION_SLUG` | ✓ | ✓ |
| `NEXT_PUBLIC_SITE_URL` | ✓ | ✓ |
| `NEXT_PUBLIC_SUPABASE_URL` | ✓ | ✓ |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | ✓ | ✓ |
| `NEXT_PUBLIC_HERO_VIDEO` (valfri) | ✓ | |
| `SUPABASE_SERVICE_ROLE_KEY` | | ✓ |
| `RESEND_API_KEY`, `EMAIL_FROM` (samma i alla deployer) | | ✓ |
| `ADMIN_NOTIFICATION_EMAIL` (valfri) | | ✓ |

"Vid bygget" = tillgänglig vid bygget i Coolify, med appens *Build secrets*
satt till *Docker BuildKit secrets*. Coolify skickar då varje byggvariabel som
BuildKit-secret med variabelns namn som id, och Dockerfilen monterar dem i
byggsteget. `DATABASE_URL` får aldrig gå som vanligt build-argument, och
bygget stoppar om den saknas som secret. Hemligheter som bara behövs vid
körning (`SUPABASE_SERVICE_ROLE_KEY` och Resend-nyckeln) ska inte
vara tillgängliga vid bygget. De publika sidorna
förrenderas med föreningens data, så bygget läser databasen, och `NEXT_PUBLIC_*`
bakas in i klientkoden – ändras de krävs ett nytt bygge, inte bara omstart.
`DIRECT_URL` behövs bara när migreringar körs (lokalt), inte i Coolify.

Herofilmen ligger inte i repot och följer därför inte med i bygget: lägg den i
Supabase Storage (publik bucket) eller på en CDN och ange adressen i
`NEXT_PUBLIC_HERO_VIDEO`.

Servern har 2 vCPU/4 GB: ställ Coolify på **ett bygge i taget** (Servers →
localhost → Advanced → Concurrent builds = 1). Dockerfilen sätter ett minnestak
för bygget; sätt gärna även ett minnestak per container (ca 350 MB) under
applikationens *Resource Limits*.

## Funktioner

**Publikt**

- Startsida, Om föreningen, Styrelse & valberedning
- Nyheter/Aktuellt
- Dokument (publika)
- För mäklare/köpare (föreningsfakta)
- Felanmälan (formulär → e-post till styrelsen)
- Vanliga frågor (sök, kategorier och utfällbara svar)
- Kontakt, Integritetspolicy

**Mina sidor** (lägenhetens konto, skapat med koden i brevet)

- Felanmälningar med status och styrelsens svar
- Interna dokument (t.ex. protokoll)
- Min lägenhet: fakta, planritning och bilder
- Sälja bostaden: annonsen skickas till styrelsen, eller publiceras av kontot
  självt med annonsrätt

**Adminpanel** (styrelsen) – styrelsen redigerar allt själv:

- Nyheter, dokument, styrelse/valberedning, föreningsfakta, sidtexter
- Felanmälningar (status, svar till anmälaren, mötesläge)
- Till salu (annonser och annonsrätt) och trapphustavlor
- Konton: personliga styrelseadmins (med MFA när strömbrytaren är på) och
  övergång från äldre hushållsroller
- Vanliga frågor: frågor och svar, utkast, kategorier, ordning med dra och
  släpp, förhandsgranskning (se nedan)

### Vanliga frågor

Sidan `/vanliga-fragor` och adminsektionen Vanliga frågor (`/admin/vanliga-fragor`).
Tabellerna är `FaqCategory` och `FaqItem`, scopade per förening som allt annat.
Varje förening har alltså sina egna frågor, och en ny förening börjar tom.
`db:seed` lägger in några demofrågor.

- Bara publicerade frågor hämtas till den publika sidan. Utkast syns i admin
  och i förhandsgranskningen (`/admin/vanliga-fragor/forhandsgranska`).
- Svaren är vanlig text. En tom rad ger ett nytt stycke, och `- ` och `1. `
  ger listor. Webbadresser och e-postadresser blir länkar. HTML tas inte emot
  och renderas aldrig.
- När en kategori tas bort raderas aldrig frågorna i den. Admin väljer en annan
  kategori eller "Utan kategori", och flytten sker i samma transaktion.
- Sidan förrenderas vid bygget och läser då tabellerna. Tabellerna måste alltså
  finnas i databasen innan en version med Vanliga frågor deployas (se ordningen
  nedan).

**Supportläge** (JnM)

- Hus och lägenheter, koder och brev, ny kod och ägarbyte
- Koder och brev även från Konton, med sökning på lägenhetsnummer

## Anpassa för en ny förening

1. **Föreningsuppgifter:** namn, org.nr, adress, kontakt och förvaltare fylls i
   av styrelsen under Admin → Föreningsinfo → Namn och kontakt. Sajtens adress
   och logotypfiler ligger i [`src/config/siteConfig.ts`](src/config/siteConfig.ts),
   menyns struktur i [`src/config/site.ts`](src/config/site.ts).
2. **Färger & typsnitt:** [`src/app/globals.css`](src/app/globals.css) – byt
   `--color-brand-*` till föreningens profilfärg.
3. **Logotyp:** ersätt logotyperna i `public/images/` (se `siteConfig.logo`).
4. **Bakgrund i heron:** välj i `hero` överst i
   [`src/config/siteConfig.ts`](src/config/siteConfig.ts) genom att kommentera
   ut raden du inte vill använda:
   ```ts
   const hero: HeroBackground = {
     video: process.env.NEXT_PUBLIC_HERO_VIDEO, // film – går före bilden
     image: "/images/hero.webp",                 // bild – när ingen film används
   };
   ```
   Båda bortkommenterade ger den gröna bakgrunden (`brand-800`), som är
   grundsidans standard. Bilden läggs i `public/images/`. Filmen ligger inte i
   repot: lägg den i `public/videos/` eller på en CDN och peka ut den med
   `NEXT_PUBLIC_HERO_VIDEO` i deployens env (läses vid bygget). Bilden tonar
   fram med en långsam zoom, och toningen över bild och film följer
   `--color-brand-900`.
5. **Startinnehåll:** ändra innehållet direkt i adminpanelen, eller redigera
   seed-datan i [`prisma/seed.ts`](prisma/seed.ts) och kör om `npm run db:seed`.

## Projektstruktur

```
src/
  app/
    (publika sidor)      page.tsx, om-foreningen, styrelse, nyheter, dokument,
                         for-maklare, felanmalan, vanliga-fragor, kontakt,
                         integritetspolicy
    logga-in, aktivera   Inloggning och aktivering med engångskoden i brevet
    tvafaktor/           Registrering och kontroll av styrelseadminens MFA
    medlem/              Inloggat medlemsområde (skyddat)
    admin/               Adminpanel (skyddad, endast styrelse)
  components/
    ui/                  Återanvändbart UI-kit (Button, Card, Field, …)
    layout/              Sidhuvud, sidfot, delnavigation
  config/siteConfig.ts   Logotyp, hero, adress   config/site.ts  Navigation
  proxy.ts               Refreshar Supabase-sessionen på varje request
  lib/
    prisma.ts            Prisma-klient (singleton)
    supabase/            Supabase-klienter (server, client, admin, middleware)
    data/                DATALAGER – Prisma-anrop mot Supabase, mappat till types
    auth.ts              getCurrentUser + guards (Supabase Auth)
    email.ts             E-post via Resend (felanmälan till styrelsen)
    types.ts             Domäntyper (datalagret mappar Prisma-rader hit)
prisma/
  schema.prisma          Datamodell (speglar src/lib/types.ts)
  seed.ts                Demoinnehåll (npm run db:seed)
scripts/
  invite-admin.ts        Bjuder in en styrelse-admin (npm run admin:invite)
```

## Backend-status

| Del       | Status                                                            |
| --------- | ----------------------------------------------------------------- |
| Databas   | ✅ Inkopplad – Supabase Postgres via Prisma (`src/lib/data/*`)     |
| Auth      | ✅ Inkopplad – Supabase Auth (`src/lib/auth.ts`, `src/lib/supabase/*`) |
| E-post    | ✅ Inkopplad – Resend (`src/lib/email.ts`), en avsändare för alla föreningar |
| Filer     | ✅ Inkopplad – Supabase Storage (`src/lib/storage.ts`), 3 buckets    |

Datalagret exponerar samma funktionssignaturer oavsett backend, så sidor och
komponenter påverkas inte när auth/e-post/lagring kopplas in.

## Skript

```bash
npm run dev        # utvecklingsserver
npm run build      # produktionsbygge (prisma generate + next build)
npm run start      # kör produktionsbygget
npm run lint       # ESLint
npm run typecheck  # TypeScript utan att bygga
npm run db:push    # synka schema till databasen (utan migrationsfiler)
npm run db:migrate # skapa/apply migration (dev)
npm run db:seed    # seeda demoinnehåll
npm run db:studio  # Prisma Studio (bläddra i datan)
npm run association:create  # skapa en förening; --typ samfallighet för en samfällighet
npm run admin:invite    # bjud in en styrelseadmin (engångslänk)
npm run support:link    # supportlänk till en förenings adminpanel
npm run members:legacy  # ta bort gamla personliga boendekonton (torrkörning utan --bekrafta)
npm run users:prune     # ta bort inloggningar som inte hör till någon förening
```

## Säkerhetsuppdatering och lokal Node

Säkerhetsändringarna kräver inga databasmigreringar. Se
[överlämning och driftsordning](docs/security-handover-2026-12-03.md) innan
produktionsväxling. Styrelsens admins behöver personliga konton innan
växlingen; lokal verifiering är inte verifierad produktion. Redis behövs inte
längre, se [spärren](docs/rate-limiting.md).

Windows har en projektlokal Node **22.23.5**, verifierad mot officiell SHA256.
Systemets Node/PATH ändras inte. På en ny dator körs bootstrap först:

```powershell
.\scripts\install-node.ps1
.\scripts\with-node.ps1 npm ci
.\scripts\with-node.ps1 npm run test:security
.\scripts\with-node.ps1 npm run typecheck
.\scripts\with-node.ps1 npm run build
.\scripts\with-node.ps1 node scripts/verify-runtime.mjs
```

För kommandon med egna `--`-avgränsare, skicka argumenten som en explicit
PowerShell-array till `-CommandArgs` så att PowerShell inte tar bort avgränsaren.
Andra plattformar använder säkerhetsfixad Node 22.23.5 eller senare inom 22,
alternativt minst 24.22.3 inom 24, enligt `engines.node`. `.npmrc` nekar äldre
runtime. `.tools` är lokal, Git-ignorerad och undantas från Docker/typkontroll.
Dockerbasen är låst till Node 22.23.5 och en verifierad image-digest.

Prisma och Prisma Client ligger kvar på 6.19.3. Två snäva overrides under
`@prisma/config@6.19.3` väljer `deepmerge-ts@8.0.2` och `effect@3.22.5` för
säkerhetsfixarna. Faktisk Prisma-konfigurationsladdning, nested merge,
felaktig konfiguration och klientgenerering kontrolleras; detta är en lokal
kompatibilitetsåtgärd, inte en officiell Prisma6-uppgradering. Om egna Prisma-
konfigurationer/Map-merges införs ska kompatibiliteten granskas igen.
Overrides ska omprövas när Prisma levererar en kompatibel officiell fix.

Efter driftsättning, i den körande containerns terminal:

```sh
node /app/verify-runtime.mjs
```

Resultatet måste visa `valid: true`. Skriptet laddar även Sharps native-bibliotek
via Nexts egen modulupplösning. Det gör inga databas- eller externa anrop.
