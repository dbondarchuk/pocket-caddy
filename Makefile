.PHONY: install dev build start test docker docker-up clean

install:
	npm install

dev:
	npm run dev

build:
	npm run build

start:
	npm run start

test:
	npm run test

docker:
	docker build -t pocket-caddy:local .

docker-up:
	docker compose up --build -d

clean:
	rm -rf server/dist web/dist data node_modules server/node_modules web/node_modules
