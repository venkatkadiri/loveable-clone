# syntax=docker/dockerfile:1

FROM liquibase/liquibase:4.31.1

COPY server/liquibase /workspace/liquibase
WORKDIR /workspace/liquibase
