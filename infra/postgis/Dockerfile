# The PostGIS server of the restore (POSTGIS_IMAGE in scripts/lib/pg-restore.ts): the official
# PostgreSQL 18 image, which follows the minor releases, on Debian 12 as on Alwaysdata. Why no
# public PostGIS image: "Restore" in docs/agents/backups.md.
FROM postgres:18-bookworm

# PostGIS 3.6 as on Alwaysdata. The PGDG source of the base image holds only the newest PostGIS
# (3.7.0 on 9 December 2026); older versions are in PGDG's archive, signed with the same key, and
# served over HTTPS only, hence ca-certificates.
ARG POSTGIS_VERSION=3.6.4+dfsg-2.pgdg12+1

RUN apt-get update \
  && apt-get install -y --no-install-recommends ca-certificates \
  && echo "deb [ signed-by=/usr/local/share/keyrings/postgres.gpg.asc ] https://apt-archive.postgresql.org/pub/repos/apt bookworm-pgdg-archive main" \
    > /etc/apt/sources.list.d/pgdg-archive.list \
  && apt-get update \
  && apt-get install -y --no-install-recommends \
    "postgresql-18-postgis-3=${POSTGIS_VERSION}" \
    "postgresql-18-postgis-3-scripts=${POSTGIS_VERSION}" \
  && rm -rf /var/lib/apt/lists/*
