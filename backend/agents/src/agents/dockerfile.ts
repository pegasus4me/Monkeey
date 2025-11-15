import { DeploymentState } from '../types';

export async function generateDockerfileAgent(state: DeploymentState): Promise<Partial<DeploymentState>> {
  console.log('📝 Generating Dockerfile for:', state.techStack?.framework);

  if (!state.techStack) {
    return {
      errors: [...state.errors, 'No tech stack information available'],
      status: 'failed'
    };
  }

  let dockerfile = '';

  switch (state.techStack.runtime) {
    case 'node':
      dockerfile = generateNodeDockerfile(state.techStack);
      break;
    case 'python':
      dockerfile = generatePythonDockerfile(state.techStack);
      break;
    case 'go':
      dockerfile = generateGoDockerfile(state.techStack);
      break;
    default:
      dockerfile = generateNodeDockerfile(state.techStack); // fallback
  }

  console.log('✅ Dockerfile generated');

  return {
    dockerfile,
    status: 'building'
  };
}

function generateNodeDockerfile(techStack: any): string {
  const nodeVersion = '20';
  const port = '8080';

  return `# Build stage
FROM node:${nodeVersion}-alpine AS builder

WORKDIR /app

# Copy package files
COPY package*.json ./

# Install dependencies
RUN npm ci --only=production

# Copy source code
COPY . .

# Build if needed
${techStack.buildCommand ? `RUN ${techStack.buildCommand}` : ''}

# Production stage
FROM node:${nodeVersion}-alpine

WORKDIR /app

# Copy from builder
COPY --from=builder /app .

# Expose port
EXPOSE ${port}

# Health check
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \\
  CMD node -e "require('http').get('http://localhost:${port}/health', (r) => {process.exit(r.statusCode === 200 ? 0 : 1)})"

# Start application
CMD ["${techStack.startCommand || 'npm start'}"]
`;
}

function generatePythonDockerfile(techStack: any): string {
  return `FROM python:3.11-slim

WORKDIR /app

# Copy requirements
COPY requirements.txt .

# Install dependencies
RUN pip install --no-cache-dir -r requirements.txt

# Copy source code
COPY . .

# Expose port
EXPOSE 8080

# Health check
HEALTHCHECK --interval=30s --timeout=3s CMD curl -f http://localhost:8080/health || exit 1

# Start application
CMD ["${techStack.startCommand || 'python main.py'}"]
`;
}

function generateGoDockerfile(techStack: any): string {
  return `# Build stage
FROM golang:1.21-alpine AS builder

WORKDIR /app

# Copy go mod files
COPY go.* ./

# Download dependencies
RUN go mod download

# Copy source
COPY . .

# Build
RUN CGO_ENABLED=0 GOOS=linux go build -o main .

# Production stage
FROM alpine:latest

WORKDIR /app

# Copy binary
COPY --from=builder /app/main .

# Expose port
EXPOSE 8080

# Health check
HEALTHCHECK --interval=30s --timeout=3s CMD wget --no-verbose --tries=1 --spider http://localhost:8080/health || exit 1

# Run
CMD ["./main"]
`;
}
