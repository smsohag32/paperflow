# PaperFlow Enterprise Server Pro — Self-Hosted TeX Live Compilation Companion
# Build: docker build -t paperflow-tex-server ./docker/tex-server
# Run:   docker run -p 8090:8090 paperflow-tex-server
FROM texlive/texlive:latest-small

RUN apt-get update && apt-get install -y --no-install-recommends nodejs npm && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY server.mjs /app/server.mjs

EXPOSE 8090
ENV PORT=8090
CMD ["node", "/app/server.mjs"]
