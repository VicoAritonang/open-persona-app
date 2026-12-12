# The web app as a standalone Node server, for running the whole lab locally
# with ../docker-compose.yml. Vercel builds it its own way.

FROM node:22-alpine AS build
WORKDIR /web
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
# Shown to users in code snippets; baked in at build time.
ARG NEXT_PUBLIC_OPENPERSONA_API_URL=http://localhost:8080
ARG NEXT_PUBLIC_OPENPERSONA_STREAM_URL=http://localhost:8080
ENV NEXT_PUBLIC_OPENPERSONA_API_URL=$NEXT_PUBLIC_OPENPERSONA_API_URL \
    NEXT_PUBLIC_OPENPERSONA_STREAM_URL=$NEXT_PUBLIC_OPENPERSONA_STREAM_URL \
    NEXT_OUTPUT=standalone \
    NEXT_TELEMETRY_DISABLED=1
RUN npm run build

FROM node:22-alpine
WORKDIR /web
ENV NODE_ENV=production PORT=3000 HOSTNAME=0.0.0.0 NEXT_TELEMETRY_DISABLED=1
COPY --from=build /web/.next/standalone ./
COPY --from=build /web/.next/static ./.next/static
COPY --from=build /web/public ./public
USER node
EXPOSE 3000
CMD ["node", "server.js"]
