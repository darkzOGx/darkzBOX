#!/bin/sh
set -eu
cd "$(dirname "$0")"
compose() {
  docker compose -f docker-compose.prod.yml "$@"
}
compose config --quiet
compose build setup app
# Stop only this project's app before upgrading its database.
compose stop app
compose up -d --wait --wait-timeout 180
compose ps
