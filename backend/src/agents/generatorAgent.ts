import fs from 'fs/promises';
import path from 'path';
import { Mistral } from '@mistralai/mistralai';

const mistral = new Mistral({
  apiKey: process.env.MISTRAL_API || ''
});

interface GeneratorConfig {
  repoPath: string;
  framework: string;
  language: string;
  buildCommand: string;
  startCommand: string;
  port: number;
  hasDockerfile: boolean;
}

interface GeneratorResult {
  dockerfileGenerated: boolean;
  dockerfilePath?: string;
  fixesApplied: string[];
}

export async function generateMissingFiles(config: GeneratorConfig): Promise<GeneratorResult> {
  console.log('🔧 Generator Agent: Starting...');

  const result: GeneratorResult = {
    dockerfileGenerated: false,
    fixesApplied: []
  };

  try {
    // Generate Dockerfile if missing
    if (!config.hasDockerfile) {
      console.log('📝 Generating Dockerfile...');
      const dockerfile = await generateDockerfile(config);
      const dockerfilePath = path.join(config.repoPath, 'Dockerfile');

      await fs.writeFile(dockerfilePath, dockerfile);

      result.dockerfileGenerated = true;
      result.dockerfilePath = dockerfilePath;
      result.fixesApplied.push('Generated Dockerfile');

      console.log('✅ Dockerfile created');
    } else {
      console.log('✅ Dockerfile already exists');
    }

    // Check for .dockerignore
    const dockerignorePath = path.join(config.repoPath, '.dockerignore');
    const dockerignoreExists = await fileExists(dockerignorePath);

    if (!dockerignoreExists) {
      const dockerignore = generateDockerignore();
      await fs.writeFile(dockerignorePath, dockerignore);
      result.fixesApplied.push('Generated .dockerignore');
      console.log('✅ .dockerignore created');
    }

    console.log('✅ Generator Agent: Complete');
    return result;

  } catch (error: any) {
    console.error('❌ Generator Agent error:', error);
    throw error;
  }
}

async function generateDockerfile(config: GeneratorConfig): Promise<string> {
  const prompt = `Generate a production-ready Dockerfile for this application:

Framework: ${config.framework}
Language: ${config.language}
Build command: ${config.buildCommand}
Start command: ${config.startCommand}
Port: ${config.port}

Requirements:
- Use multi-stage builds for smaller images
- Use Node.js 20 Alpine for smaller size
- Install dependencies efficiently
- Expose port ${config.port}
- Use non-root user for security
- Include health check if applicable

Generate ONLY the Dockerfile content, no explanations.`;

  try {
    const chatResponse = await mistral.chat.complete({
      model: 'mistral-small-latest',
      messages: [
        { role: 'user', content: prompt }
      ]
    });

    let dockerfile = chatResponse.choices?.[0]?.message?.content || '';

    // Clean up markdown code blocks if present
    dockerfile = dockerfile.replace(/```dockerfile\n?/g, '').replace(/```\n?/g, '').trim();

    // Fallback template if AI fails
    if (!dockerfile || dockerfile.length < 50) {
      console.warn('⚠️  AI-generated Dockerfile too short, using fallback template');
      dockerfile = getFallbackDockerfile(config);
    }

    return dockerfile;

  } catch (error) {
    console.error('❌ Mistral AI error, using fallback Dockerfile:', error);
    return getFallbackDockerfile(config);
  }
}

function getFallbackDockerfile(config: GeneratorConfig): string {
  // Detect framework and return appropriate template
  const framework = config.framework.toLowerCase();

  if (framework.includes('next')) {
    return `# Next.js Production Dockerfile
FROM node:20-alpine AS base

# Install dependencies only when needed
FROM base AS deps
RUN apk add --no-cache libc6-compat
WORKDIR /app

COPY package*.json ./
RUN npm ci

# Rebuild the source code only when needed
FROM base AS builder
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .

RUN npm run build

# Production image
FROM base AS runner
WORKDIR /app

ENV NODE_ENV production

RUN addgroup --system --gid 1001 nodejs
RUN adduser --system --uid 1001 nextjs

COPY --from=builder /app/public ./public
COPY --from=builder --chown=nextjs:nodejs /app/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /app/.next/static ./.next/static

USER nextjs

EXPOSE ${config.port}

ENV PORT ${config.port}

CMD ["node", "server.js"]`;
  }

  if (framework.includes('react') || framework.includes('vite')) {
    // Ensure build command uses npm/npx if it's a bare command
    let buildCmd = config.buildCommand;
    if (!buildCmd.startsWith('npm') && !buildCmd.startsWith('npx') && !buildCmd.startsWith('yarn')) {
      buildCmd = `npm run build`;
    }

    return `# React/Vite Production Dockerfile
FROM node:20-alpine AS build

WORKDIR /app

COPY package*.json ./
RUN npm ci

COPY . .
RUN ${buildCmd}

# Production stage with nginx
FROM nginx:alpine

COPY --from=build /app/dist /usr/share/nginx/html

# Create nginx config
RUN echo 'server { \\
    listen ${config.port}; \\
    location / { \\
        root /usr/share/nginx/html; \\
        try_files $uri $uri/ /index.html; \\
    } \\
}' > /etc/nginx/conf.d/default.conf

EXPOSE ${config.port}

CMD ["nginx", "-g", "daemon off;"]`;
  }

  // Generic Node.js template
  // Ensure build command uses npm/npx if it's a bare command
  let buildCmd = config.buildCommand;
  if (buildCmd !== 'none' && !buildCmd.startsWith('npm') && !buildCmd.startsWith('npx') && !buildCmd.startsWith('yarn')) {
    buildCmd = `npm run build`;
  }

  return `# Node.js Production Dockerfile
FROM node:20-alpine AS build

WORKDIR /app

COPY package*.json ./
RUN npm ci

COPY . .
${buildCmd !== 'none' ? `RUN ${buildCmd}` : ''}

# Production stage
FROM node:20-alpine

WORKDIR /app

ENV NODE_ENV production

RUN addgroup -g 1001 -S nodejs
RUN adduser -S nodejs -u 1001

COPY --from=build /app/package*.json ./
RUN npm ci --only=production

COPY --from=build --chown=nodejs:nodejs /app .

USER nodejs

EXPOSE ${config.port}

CMD [${config.startCommand.includes('npm') ? `"npm", "start"` : `"node", "index.js"`}]`;
}

function generateDockerignore(): string {
  return `node_modules
npm-debug.log
.git
.gitignore
.env
.env.local
.env.*.local
README.md
.DS_Store
dist
build
.next
coverage
.vscode
.idea
*.log`;
}

async function fileExists(filePath: string): Promise<boolean> {
  try {
    await fs.access(filePath);
    return true;
  } catch {
    return false;
  }
}
