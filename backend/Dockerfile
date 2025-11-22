# Start from base node alpine image
FROM node:20-alpine


WORKDIR /opt/app

COPY *.js ./
COPY *.json ./
COPY db ./db
COPY routes ./routes
COPY utils ./utils
RUN npm install

EXPOSE 3005

CMD ["node", "index.js"]

