FROM node:20-slim

# Install LibreOffice + Python + pdf2docx for high-fidelity Word <-> PDF conversions
RUN apt-get update && apt-get install -y --no-install-recommends \
    libreoffice \
    fonts-liberation \
    fonts-dejavu \
    python3 \
    python3-pip \
    && pip3 install --no-cache-dir --break-system-packages pdf2docx \
    && apt-get clean \
    && rm -rf /var/lib/apt/lists/*

ENV PYTHON_PATH=python3
ENV NODE_ENV=production

WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev
COPY . .

EXPOSE 3000
CMD ["npm", "start"]
