FROM node:22-alpine AS builder
WORKDIR /app

ARG VITE_API_URL=http://localhost:4000
ARG VITE_WS_URL=http://localhost:4000
ENV VITE_API_URL=$VITE_API_URL
ENV VITE_WS_URL=$VITE_WS_URL

COPY package.json tsconfig.base.json ./
COPY packages/shared/package.json packages/shared/
COPY apps/web/package.json apps/web/

RUN npm install --workspace=@listen-together/shared --workspace=@listen-together/web

COPY packages/shared packages/shared
COPY apps/web apps/web

RUN npm run build --workspace=@listen-together/shared
RUN npm run build --workspace=@listen-together/web

FROM nginx:1.27-alpine
COPY apps/web/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=builder /app/apps/web/dist /usr/share/nginx/html
EXPOSE 80
CMD ["nginx", "-g", "daemon off;"]
