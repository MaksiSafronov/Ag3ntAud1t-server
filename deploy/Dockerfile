FROM node:24-alpine
WORKDIR /app
COPY server/ ./server/
COPY shared/scenarios.mts ./shared/scenarios.mts
ENV HOST=0.0.0.0
RUN mkdir -p /app/data && chown node:node /app/data
USER node
