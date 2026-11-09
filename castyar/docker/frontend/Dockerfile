FROM nginxinc/nginx-unprivileged:1.28-alpine
COPY docker/frontend/nginx.conf /etc/nginx/conf.d/default.conf
COPY frontend/ /usr/share/nginx/html/
COPY docker/frontend/version-assets.sh /tmp/version-assets.sh
USER root
RUN sh /tmp/version-assets.sh && rm /tmp/version-assets.sh
USER 101
EXPOSE 8080
