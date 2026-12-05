FROM nginx:1.30-alpine
ARG NGINX_CONFIG=nginx.conf
COPY index.html /usr/share/nginx/html/index.html
COPY styles.css /usr/share/nginx/html/styles.css
COPY app.js /usr/share/nginx/html/app.js
COPY wheel-fit.js /usr/share/nginx/html/wheel-fit.js
COPY assets /usr/share/nginx/html/assets
COPY favicon.ico /usr/share/nginx/html/favicon.ico
COPY ${NGINX_CONFIG} /etc/nginx/conf.d/default.conf
