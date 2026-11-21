# Release transport: gosu is reproduced by postgres.Dockerfile and SHA-256 verified.
FROM postgres:18.6-alpine3.24
RUN apk upgrade --no-cache && apk add --no-cache 'libcrypto3>=3.5.9-r1' 'libssl3>=3.5.9-r1' 'libxml2>=2.13.9-r3'
COPY gosu /usr/local/bin/gosu
RUN chmod 755 /usr/local/bin/gosu
