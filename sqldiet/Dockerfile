FROM node:22-alpine
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY . .
EXPOSE 3000
# First start: load the ready-made food and survey data into the tables that are still empty (never blocks the start on failure)
CMD ["sh", "-c", "node scripts/load-data.js --if-empty; exec node server.js"]
