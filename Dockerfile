FROM node:24-bookworm AS dist
WORKDIR /app

ARG COMPILER_PARAM=""
ENV COMPILER_PARAM=$COMPILER_PARAM

RUN if [ -n "$COMPILER_PARAM" ]; then \
    apt-get update && apt-get install -y --no-install-recommends openjdk-17-jre-headless && \
    wget -qO- https://github.com/sbt/sbt/releases/download/v1.5.0/sbt-1.5.0.tgz | tar xz -C /usr/share/ && \
    ln -s /usr/share/sbt/bin/sbt /usr/local/bin/sbt; \
    fi

COPY . .
RUN sh scripts/build.sh

FROM nginx:latest

COPY nginx-ide.conf /etc/nginx/conf.d/
COPY --from=dist /app/dist /usr/share/nginx/dist
RUN nginx -t
