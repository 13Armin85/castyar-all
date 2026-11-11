# Release transport: gosu is reproduced by postgres.Dockerfile and SHA-256 verified.
FROM postgres:18.6-alpine3.24
RUN apk upgrade --no-cache
COPY gosu /usr/local/bin/gosu
RUN chmod 755 /usr/local/bin/gosu
