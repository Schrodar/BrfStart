# Införande av säkrare aktivering och styrelseinloggning

Denna ändring gäller generiskBrfSida. Den ändrar applikationskod och tester, inte
databasschema eller befintliga databasrader. Inga inbjudningar, brev,
Supabase-användare eller MFA-faktorer har skapats eller ändrats under arbetet.
En lokal testkörning är inte ett bevis på att den körande containern använder koden.

## Vad koden nu kräver

- Hushållets brev innehåller en engångskod som gäller i 14 dagar från
  `accessCodeCreatedAt`. Hash och tid töms atomiskt innan ett konto ändras i Auth.
  Samtidiga försök kan inte använda samma kod två gånger. Utgångna, saknade,
  framtidsdaterade och redan förbrukade koder avvisas.
- En förbrukad kod eller inbjudan återöppnas aldrig efter ett fel hos Auth eller
  databasen. Ett timeoutfel kan innebära att lösenordet redan ändrats. Support
  behöver kontrollera utfallet innan ett nytt brev eller en ny länk skapas.
- Hushållskoden får inte återställa ett konto med lagrad adminroll, ett spärrat
  medlemskonto eller ta över en annan persons konto kopplat till bostaden.
- Hushållskonton kan inte längre upphöjas till admin. Äldre rader med adminroll
  lämnas kvar i databasen, men får effektivt endast medlemsbehörighet. Det gäller
  även `/api/me`, serveråtgärder och åtkomst till styrelsedokument.
- Styrelseadmin använder personlig e-post och MFA. Servern verifierar
  Supabase-användaren, godkänd medlemsstatus, effektiv personlig adminroll,
  aktuell AAL2-session och att en verifierad faktor fortfarande finns hos Auth.
  AAL1 ger ingen adminåtkomst. En giltig supportsession hanteras som tidigare
  separat och markerar skrivningar för supportloggen.
- `/tvafaktor` ger registrering av TOTP, val av redan verifierad TOTP-faktor,
  kodkontroll, felmeddelanden och avbryt/utloggning. Verifierade faktorer tas
  aldrig bort efter enbart lösenordsinloggning. En redan verifierad faktor av
  annan typ hänvisas till JnM; denna UI stödjer TOTP.
- Login, aktivering och MFA reserverar ett delat rate-limit-försök före
  databas-/Auth-arbete. Saknad eller otillgänglig limiter stoppar försöket.
  Driftsätt därför den dokumenterade limiterkonfigurationen samtidigt med koden.

## Manuellt före produktionsväxling

1. Konfigurera delad rate limiting enligt projektets `.env.example` och
   driftsinstruktioner. Kontrollera betrodd proxy/IP-header. Lämna aldrig
   utvecklingsundantag för minnesräknare påslagna i produktion.
2. Bekräfta i rätt Supabase-projekt att TOTP enrollment och verifiering är
   aktiverade. Testa först med ett separat testkonto i testmiljön.
3. Inventera äldre hushållsadmins via Konton/supportläget. För varje berörd
   ledamot: verifiera identitet och personlig e-post via en sedan tidigare känd
   kontaktväg. Låt JnM bjuda in personen till rätt förening med personlig e-post.
   Ett hushållskonto på `konto.invalid` är inte en personlig adress.
4. Säkerställ att minst en behörig personlig admin kan genomföra MFA i
   testmiljön och att JnM:s ordinarie supportväg fungerar. Den nya koden ger
   gamla hushållsadmins enbart medlemsåtkomst direkt vid driftsättning; ingen
   databasuppdatering krävs för detta.
5. Efter att den personliga inloggningen fungerar kan en behörig admin eller
   JnM ta bort den gamla hushållsadminrollen under Konton. Detta är en manuell
   behörighetsåtgärd, inte en automatiskt körd migration. Hushållets medlem,
   felanmälningar och övriga medlemsdata ska behållas.
6. Äldre brev omfattas också av tidsgränsen. Koder äldre än 14 dagar kommer
   inte att fungera. Informera hushållen och utfärda nya brev efter kontroll
   när det behövs; skicka inte ut nya koder automatiskt till alla.

## Återställning av hushållets medlemskonto

1. Kontrollera mottagare, rätt förening och bostad via den överenskomna
   identitetskontrollen. Ett påstående i e-post räcker inte ensamt.
2. Öppna JnM:s verifierade supportläge. Utfärda **Ny kod** för bostaden och
   lämna det nya brevet genom föreningens kontrollerade distributionsväg.
   Koden gäller i 14 dagar och en gång; den ersätter den gamla.
3. Mottagaren väljer nytt lösenord på `/aktivera`. Ett befintligt vanligt konto
   uppdateras via `auth.admin.updateUserById`; identiteten raderas inte.
4. Om kontot fortfarande har en gammal adminroll eller är ett personligt konto
   ska övergången först hanteras separat. Försök inte kringgå spärren genom
   upprepade brev. Om Auth eller databasen gav fel: kontrollera om kontot eller
   lösenordet redan ändrats och skapa därefter en ny engångskod vid behov.

## Personlig styrelseadmin: inbjudan och återställning

Använd i första hand JnM-panelens personliga inbjudan efter identitetskontroll.
Som befintlig reservväg finns nedanstående kommandon. De visas som operatörs-
instruktioner och har **inte körts** under detta arbete. Kör endast i rätt
miljö, med rätt föreningsslug och behörig operatör. Kopiera aldrig en skarp
token eller återställningslänk till en ärenderapport eller allmän logg.

Ny personlig admin:

```powershell
npm run admin:invite -- <förening-slug> <personlig-e-post> <https://föreningens-domän> "Förnamn Efternamn"
```

Ny återställningslänk till en redan befintlig personlig admin:

```powershell
npm run admin:invite -- <förening-slug> <personlig-e-post> <https://föreningens-domän> "Förnamn Efternamn" --reset
```

`--reset` krävs för befintlig admin. Scriptet avvisar hushållsadresser och
återkallar äldre öppna personliga inbjudningar för samma adress i föreningen.
Länken gäller i sju dagar och får användas en gång. Överlämna den via en
verifierad personlig kanal. Mottagaren väljer lösenord och genomför MFA före
adminåtkomst. Befintliga verifierade MFA-faktorer tas inte bort av lösenordsbyte.

Vid borttappad MFA-enhet krävs separat identitetskontroll av JnM och en behörig
operatörs faktoråterställning i rätt Supabase-projekt. Radera inte användaren
eller databasschemat för att lösa ett MFA-problem. Granska aktiva sessioner,
återkalla dem enligt incidentrutinen och låt personen registrera ny faktor.
Ingen automatisk funktion för borttagning av verifierade faktorer har införts.

## Sessioner och kvarvarande driftkontroll

Det officiella Auth-flödet för administrativt lösenordsbyte anropar
`UpdatePassword(tx, nil)`, som loggar ut samtliga sessioner via `Logout`.
Detta används i stället för att först radera användaren och sedan försöka
återskapa den. Källor: [Supabase adminUserUpdate](https://github.com/supabase/auth/blob/master/internal/api/admin.go),
[Supabase UpdatePassword](https://github.com/supabase/auth/blob/master/internal/models/user.go).

Redan utfärdade access-token/JWT kan ändå vara giltiga tills de löper ut;
omedelbar global tokeninvalidering utlovas inte. Den körande Auth-versionen,
sessionernas verkliga livslängd och projektets konfiguration har inte
kontrollerats lokalt. Verifiera i testmiljön att gamla refresh-token inte kan
förnya sessioner efter återställning och dokumentera JWT-expirationen.
Se [Supabase sessions](https://supabase.com/docs/guides/auth/sessions) och
[sign out](https://supabase.com/docs/guides/auth/signout).

## Verifiering före godkänd driftsättning

Kör lokalt `node --test tests/auth-security.test.mjs` samt projektets samlade
tester, typkontroll, lint och produktionsbygge. Auth-testerna använder aktuell
TypeScript-kod i en VM med strikt importlista och mockade Next-/Auth-/DB-/
lagringsanrop. De kontrollerar samtidighet, spärrar före mutation, koders
livslängd, engångsinbjudningar, effektiva roller, MFA och nekad limiter. De
startar ingen server och bevisar inte Supabase-, proxy- eller produktionsdrift.

I testmiljön behöver en operatör dessutom kontrollera:

- Engångskod, utgången kod, återanvändning och två samtidiga försök; därefter
  att endast det förväntade medlemskontot och dess bostad påverkas.
- Ny personlig admin: lösenord, TOTP-registrering, giltig/felaktig kod,
  avbryt/utloggning och återinloggning med befintlig faktor.
- AAL1 direkt mot adminformulär och styrelsedokument nekas; godkänd AAL2 tillåts.
  Avstängt medlemskap och gammal hushållsadminroll ger aldrig adminåtkomst.
- Personlig lösenordsåterställning behåller befintlig MFA och kräver den på nytt.
  Supportsession kan öppnas och avslutas med bibehållen loggning.
- Limiterfel ger ett användbart fel och inga kontoändringar. Flera containrar
  delar samma räknare och rätt namespace; spoofade IP-headers ger ingen bypass.
- Efter Dockerombyggnad och driftsättning: kontrollera rätt image/revision,
  körande beroendeversioner och ovanstående grundflöden igen. Ingen del av detta
  ska rapporteras som verifierad produktion förrän det faktiskt kontrollerats.
