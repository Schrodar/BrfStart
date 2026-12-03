# syntax=docker/dockerfile:1
# =============================================================================
# Docker-image för en förenings deploy (Coolify på egen VPS).
# =============================================================================
# Två steg: `builder` installerar allt och kör `next build`, `runner` innehåller
# bara den fristående servern (output: "standalone" i next.config.ts). Det som
# hamnar i builder – inklusive bygg-variablerna nedan – följer inte med till
# den färdiga imagen.
#
# Varje förening byggs för sig: de publika sidorna förrenderas med föreningens
# data redan vid bygget, och NEXT_PUBLIC_* bakas in i klientkoden. Bygget
# behöver därför databasen och föreningens variabler. DATABASE_URL måste
# tillföras som BuildKit-secret med id DATABASE_URL, aldrig som ARG.
#
# I Coolify: sätt appens Build secrets till "Docker BuildKit secrets" och låt
# byggvariablerna vara tillgängliga vid bygget. Coolify skickar då varje
# byggvariabel som secret med variabelns namn som id, och inga byggargument.
# Därför monteras även ASSOCIATION_SLUG och NEXT_PUBLIC_* som secrets i
# byggsteget. Med Docker CLI går de publika värdena lika bra som --build-arg:
# docker build --secret id=DATABASE_URL,env=DATABASE_URL \
#   --build-arg ASSOCIATION_SLUG=... --build-arg NEXT_PUBLIC_SITE_URL=... .

FROM node:22.23.5-bookworm-slim@sha256:be979e5523c76fa4d5ca4ebd3099078f220aa47ec39c48ad5b5df9314debd6eb AS base
# Prisma läser OpenSSL-versionen från systemet för att välja rätt motor.
RUN apt-get update \
  && apt-get install -y --no-install-recommends openssl ca-certificates \
  && rm -rf /var/lib/apt/lists/*
WORKDIR /app

# --- Bygge -------------------------------------------------------------------
FROM base AS builder

# Schemat måste finnas före `npm ci`: postinstall kör `prisma generate`.
COPY package.json package-lock.json ./
COPY prisma ./prisma
RUN npm ci

COPY . .

ARG ASSOCIATION_SLUG
ARG NEXT_PUBLIC_SITE_URL
ARG NEXT_PUBLIC_SUPABASE_URL
ARG NEXT_PUBLIC_SUPABASE_ANON_KEY
ARG NEXT_PUBLIC_HERO_VIDEO

ENV NEXT_TELEMETRY_DISABLED=1
# Tak för byggets minne, så att ett bygge på den lilla servern inte tränger
# undan de sajter som redan kör. Räcker gott för det här projektet.
ENV NODE_OPTIONS=--max-old-space-size=1536

# Slug och publika värden kommer som secret (Coolify) eller som ARG ovan
# (Docker CLI). En secret som saknas hoppas över; bara DATABASE_URL krävs.
RUN --mount=type=secret,id=DATABASE_URL,env=DATABASE_URL,required=true \
    --mount=type=secret,id=ASSOCIATION_SLUG,env=ASSOCIATION_SLUG \
    --mount=type=secret,id=NEXT_PUBLIC_SITE_URL,env=NEXT_PUBLIC_SITE_URL \
    --mount=type=secret,id=NEXT_PUBLIC_SUPABASE_URL,env=NEXT_PUBLIC_SUPABASE_URL \
    --mount=type=secret,id=NEXT_PUBLIC_SUPABASE_ANON_KEY,env=NEXT_PUBLIC_SUPABASE_ANON_KEY \
    --mount=type=secret,id=NEXT_PUBLIC_HERO_VIDEO,env=NEXT_PUBLIC_HERO_VIDEO \
    npm run build

# --- Körning -----------------------------------------------------------------
FROM base AS runner

ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3000 \
    HOSTNAME=0.0.0.0

RUN groupadd --system --gid 1001 nodejs \
  && useradd --system --uid 1001 --gid nodejs nextjs

COPY --from=builder --chown=nextjs:nodejs /app/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /app/.next/static ./.next/static
COPY --from=builder --chown=nextjs:nodejs /app/public ./public
COPY --from=builder --chown=nextjs:nodejs /app/scripts/verify-runtime.mjs ./verify-runtime.mjs

USER nextjs
EXPOSE 3000

# Utan curl/wget i imagen – node finns ändå. Startsidan är statisk och billig.
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3000/').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "server.js"]
