#!/bin/sh
set -eu
cd /usr/share/nginx/html
for asset in api.js specialties.js app.js base.css panel.css integration.css; do
    digest=$(sha256sum "$asset" | cut -c 1-16)
    sed -i "s|\"$asset\"|\"$asset?v=$digest\"|g" index.html
done
