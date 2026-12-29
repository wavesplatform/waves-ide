FROM node:24-bookworm AS dist
WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

COPY . .
ARG RIDE_JS_PACKAGE
RUN sh scripts/build.sh

FROM nginx:latest

COPY nginx-ide.conf /etc/nginx/conf.d/
COPY --from=dist /app/dist /usr/share/nginx/dist
RUN nginx -t
