# Use Node.js 20 Alpine for smaller image size
FROM node:20-alpine

# Set working directory
WORKDIR /app

# Copy package files
COPY package*.json ./

# Install production dependencies
RUN npm ci --only=production

# Copy TypeScript config
COPY tsconfig.json ./

# Copy source code
COPY src ./src

# Install TypeScript and build dependencies temporarily
RUN npm install -D typescript @types/node @types/express @types/cors @types/jsonwebtoken @types/tar

# Build TypeScript
RUN npm run build

# Remove dev dependencies to reduce image size
RUN npm prune --production

# Copy service account key (needed for Google Cloud APIs)
COPY monkeey-key.json ./

# Expose port 8080 (Cloud Run's default)
EXPOSE 8080

# Set environment to production
ENV NODE_ENV=production
ENV PORT=8080

# Start the application
CMD ["node", "dist/index.js"]
