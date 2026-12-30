FROM mcr.microsoft.com/playwright:v1.58.2-noble

WORKDIR /app
RUN npm init -y >/dev/null 2>&1 \
  && npm install --no-audit --no-fund playwright-core@1.58.2

COPY server.mjs ./server.mjs

USER pwuser
ENV NODE_ENV=production
ENV PORT=3001
EXPOSE 3001

CMD ["node", "server.mjs"]
