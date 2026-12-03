# Spärr mot gissade lösenord och koder

Ändrad 4 december 2026. Den tidigare versionen räknade alla försök i en delad
Redis och stoppade inloggningen om Redis saknades. Den finns kvar i git-historiken
(commit `1f779ee`) om en sajt någon gång behöver köras i flera containrar.

## Vad som räknas

Spärren räknar **misslyckade** försök per konto. Varje försök reserveras innan
lösenordet eller koden prövas, så att samtidiga anrop inte kan slinka förbi
gränsen. Lyckas försöket lämnas det tillbaka. Därför spärras aldrig en förening
för att många loggar in samtidigt.

| Flöde | Per konto | Per besökare (bara med betrodd IP-header) | Fönster |
| --- | ---: | ---: | --- |
| Inloggning (`login`) | 10 | 30 | 15 minuter |
| Inbjudan till befintligt konto, där lösenordet bekräftas (`login`) | delar inloggningens gräns | 30 | 15 minuter |
| Tvåfaktorkod (`mfa`) | 5 | 30 | 15 minuter |

- **Konto** är kontots e-post vid inloggning (lägenhetsnummer slås först upp
  till lägenhetens interna adress) och användarens id vid tvåfaktor. Stavning
  med versaler och mellanslag räknas som samma konto.
- **Finns inget konto** räknas försöket bara på besökaren, och bara om
  `TRUSTED_CLIENT_IP_HEADER` är satt. Utan betrodd header får okända besökare
  ingen gemensam räknare – annars skulle hela föreningen dela en gräns.
- Fönstret börjar vid räknarens första försök. Nekade försök räknas inte och
  flyttar inte fönstret. Den spärrade får veta hur många minuter som är kvar.
- Tvåfaktor: bara en kod som faktiskt prövats och var fel räknas. Fel hos
  Auth innan koden prövats lämnas tillbaka.

Ingen spärr behövs för:

- **Brevets kod** – 12 slumpade tecken ur 31 möjliga, alltså fler kombinationer
  än som går att pröva.
- **Inbjudningslänken** – 32 slumpade byte.
- **Registreringen av tvåfaktor** – ingen hemlighet prövas där.

## Var räknarna ligger

I appens minne, på `globalThis`, så att alla kopior av modulen i processen
delar dem. Det räcker eftersom varje förenings sajt körs som en enda container.

- En omstart eller ny deploy nollställer räknarna. Det kan en angripare inte
  styra.
- Minnet rymmer högst 10 000 räknare. Fylls det med påhittade konton slängs de
  räknare som har minst försök först, så att ett konto som verkligen angrips
  behåller sin räknare.
- Nycklarna innehåller bara SHA-256-hashar, aldrig e-post eller IP i klartext.
  Hashing är ändå inte anonymisering av IP-data.

**Körs en sajt i flera containrar samtidigt** räknar varje container för sig,
och gränsen blir i praktiken gånger antalet containrar. Då behövs ett delat
lager igen, till exempel Redis.

## Miljövariabler

Inga krävs. Spärren fungerar utan konfiguration.

- `TRUSTED_CLIENT_IP_HEADER` (valfri): en header som den betrodda proxyn sätter
  till besökarens adress, till exempel `x-real-ip`. Lämnas tom tills kraven
  nedan är kontrollerade.

## Proxy och klientidentitet

Att en header heter `x-forwarded-for` eller `x-real-ip` gör den inte betrodd.
Inget av dessa namn används automatiskt. Innan en header konfigureras måste:

1. Den betrodda proxyn radera besökarens inkommande värde och sätta en enda
   verifierad IP-adress från den betrodda anslutningskedjan.
2. Applikationens port vara stängd för direkt trafik som går runt proxyn.
3. Spoofade headerförsök och eventuell CDN-kedja verifieras i driftsmiljön.

Koden avvisar listor, portar, zon-id och annat än giltig IPv4/IPv6. Olika
stavningar av samma IPv6-adress normaliseras, och IPv4-mappad IPv6 delar
räknare med motsvarande IPv4-adress.

## Tester och bevisgräns

`node --test tests/rate-limit.test.mjs` kör den riktiga TypeScript-koden i en
isolerad VM utan `.env`, databas eller nätverk. Testerna täcker gräns per konto
och per besökare, återlämnade lyckade försök, fast fönster, samtidiga försök,
två kopior av modulen i samma process, hashade nycklar och fullt minne.
`tests/auth-security.test.mjs` kontrollerar att inloggning, tvåfaktor och
inbjudan reserverar på rätt konto, stoppar före Auth och lämnar tillbaka rätt.

Spärren skyddar efter att Next har tagit emot anropet. Den ersätter inte
Supabase egna gränser för de publika auth-endpointsen eller en gräns i proxyn.
