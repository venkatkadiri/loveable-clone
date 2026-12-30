{{/*
Expand the name of the chart.
*/}}
{{- define "lovable.name" -}}
{{- default .Chart.Name .Values.nameOverride | trunc 63 | trimSuffix "-" }}
{{- end }}

{{/*
Create a default fully qualified app name.
We truncate at 63 chars because some Kubernetes name fields are limited to this
(by the DNS naming spec).
*/}}
{{- define "lovable.fullname" -}}
{{- if .Values.fullnameOverride }}
{{- .Values.fullnameOverride | trunc 63 | trimSuffix "-" }}
{{- else }}
{{- $name := default .Chart.Name .Values.nameOverride }}
{{- if contains $name .Release.Name }}
{{- .Release.Name | trunc 63 | trimSuffix "-" }}
{{- else }}
{{- printf "%s-%s" .Release.Name $name | trunc 63 | trimSuffix "-" }}
{{- end }}
{{- end }}
{{- end }}

{{/*
Create chart name and version as used by the chart label.
*/}}
{{- define "lovable.chart" -}}
{{- printf "%s-%s" .Chart.Name .Chart.Version | replace "+" "_" | trunc 63 | trimSuffix "-" }}
{{- end }}

{{/*
Common labels
*/}}
{{- define "lovable.labels" -}}
helm.sh/chart: {{ include "lovable.chart" . }}
{{ include "lovable.selectorLabels" . }}
app.kubernetes.io/version: {{ .Chart.AppVersion | quote }}
app.kubernetes.io/managed-by: {{ .Release.Service }}
{{- end }}

{{/*
Selector labels
*/}}
{{- define "lovable.selectorLabels" -}}
app.kubernetes.io/name: {{ include "lovable.name" . }}
app.kubernetes.io/instance: {{ .Release.Name }}
{{- end }}

{{/*
Component resource names
*/}}
{{- define "lovable.apiFullname" -}}
{{- printf "%s-api" (include "lovable.fullname" .) | trunc 63 | trimSuffix "-" }}
{{- end }}

{{- define "lovable.workerFullname" -}}
{{- printf "%s-worker" (include "lovable.fullname" .) | trunc 63 | trimSuffix "-" }}
{{- end }}

{{- define "lovable.postgresFullname" -}}
{{- printf "%s-postgres" (include "lovable.fullname" .) | trunc 63 | trimSuffix "-" }}
{{- end }}

{{- define "lovable.temporalFullname" -}}
{{- printf "%s-temporal" (include "lovable.fullname" .) | trunc 63 | trimSuffix "-" }}
{{- end }}

{{- define "lovable.temporalUiFullname" -}}
{{- printf "%s-temporal-ui" (include "lovable.fullname" .) | trunc 63 | trimSuffix "-" }}
{{- end }}

{{- define "lovable.gatewayName" -}}
{{- if .Values.gateway.name }}
{{- .Values.gateway.name | trunc 63 | trimSuffix "-" }}
{{- else }}
{{- printf "%s-gateway" (include "lovable.fullname" .) | trunc 63 | trimSuffix "-" }}
{{- end }}
{{- end }}

{{- define "lovable.configMapName" -}}
{{- printf "%s-config" (include "lovable.fullname" .) | trunc 63 | trimSuffix "-" }}
{{- end }}

{{/*
Name of the secret holding DATABASE_URL, OPENAI_API_KEY, and E2B_API_KEY.
*/}}
{{- define "lovable.appSecretName" -}}
{{- if .Values.secrets.existingSecret }}
{{- .Values.secrets.existingSecret }}
{{- else }}
{{- printf "%s-app" (include "lovable.fullname" .) | trunc 63 | trimSuffix "-" }}
{{- end }}
{{- end }}

{{/*
Name of the secret holding PostgreSQL credentials.
*/}}
{{- define "lovable.postgresSecretName" -}}
{{- if .Values.postgres.auth.existingSecret }}
{{- .Values.postgres.auth.existingSecret }}
{{- else }}
{{- printf "%s-postgres" (include "lovable.fullname" .) | trunc 63 | trimSuffix "-" }}
{{- end }}
{{- end }}

{{/*
Name of the secret holding Temporal database credentials.
*/}}
{{- define "lovable.temporalSecretName" -}}
{{- printf "%s-temporal-db" (include "lovable.fullname" .) | trunc 63 | trimSuffix "-" }}
{{- end }}

{{/*
Service account name.
*/}}
{{- define "lovable.serviceAccountName" -}}
{{- if .Values.serviceAccount.create }}
{{- default (include "lovable.fullname" .) .Values.serviceAccount.name }}
{{- else }}
{{- default "default" .Values.serviceAccount.name }}
{{- end }}
{{- end }}

{{/*
Container image for the API and Temporal worker.
*/}}
{{- define "lovable.image" -}}
{{- printf "%s:%s" .Values.image.repository (default .Chart.AppVersion .Values.image.tag) }}
{{- end }}

{{/*
PostgreSQL connection details, whether embedded or external.
*/}}
{{- define "lovable.postgresHost" -}}
{{- if .Values.postgres.enabled }}
{{- include "lovable.postgresFullname" . }}
{{- else }}
{{- required "externalDatabase.host is required when postgres.enabled=false" .Values.externalDatabase.host }}
{{- end }}
{{- end }}

{{- define "lovable.postgresPort" -}}
{{- if .Values.postgres.enabled }}
{{- .Values.postgres.service.port | default 5432 }}
{{- else }}
{{- .Values.externalDatabase.port | default 5432 }}
{{- end }}
{{- end }}

{{- define "lovable.postgresUser" -}}
{{- if .Values.postgres.enabled }}
{{- .Values.postgres.auth.username }}
{{- else }}
{{- required "externalDatabase.username is required when postgres.enabled=false" .Values.externalDatabase.username }}
{{- end }}
{{- end }}

{{- define "lovable.postgresPassword" -}}
{{- if .Values.postgres.enabled }}
{{- .Values.postgres.auth.password }}
{{- else }}
{{- required "externalDatabase.password is required when postgres.enabled=false" .Values.externalDatabase.password }}
{{- end }}
{{- end }}

{{- define "lovable.postgresDatabase" -}}
{{- if .Values.postgres.enabled }}
{{- .Values.postgres.auth.database }}
{{- else }}
{{- .Values.externalDatabase.database | default "lovablejs" }}
{{- end }}
{{- end }}

{{/*
DATABASE_URL used by Prisma.
*/}}
{{- define "lovable.databaseUrl" -}}
{{- if .Values.secrets.databaseUrl }}
{{- .Values.secrets.databaseUrl }}
{{- else if .Values.externalDatabase.url }}
{{- .Values.externalDatabase.url }}
{{- else }}
{{- printf "postgresql://%s:%s@%s:%s/%s?schema=public" (include "lovable.postgresUser" . | urlquery) (include "lovable.postgresPassword" . | urlquery) (include "lovable.postgresHost" .) (include "lovable.postgresPort" .) (include "lovable.postgresDatabase" .) }}
{{- end }}
{{- end }}

{{/*
Address of the Temporal frontend.
*/}}
{{- define "lovable.temporalAddress" -}}
{{- if .Values.temporal.enabled }}
{{- printf "%s.%s.svc.cluster.local:%v" (include "lovable.temporalFullname" .) .Release.Namespace .Values.temporal.service.port }}
{{- else }}
{{- required "temporal.externalAddress is required when temporal.enabled=false (for example temporal-frontend.temporal.svc.cluster.local:7233)" .Values.temporal.externalAddress }}
{{- end }}
{{- end }}

{{/*
Common environment variable sources for API and worker pods.
*/}}
{{- define "lovable.podEnv" -}}
envFrom:
  - configMapRef:
      name: {{ include "lovable.configMapName" . }}
env:
  - name: DATABASE_URL
    valueFrom:
      secretKeyRef:
        name: {{ include "lovable.appSecretName" . }}
        key: DATABASE_URL
  - name: OPENAI_API_KEY
    valueFrom:
      secretKeyRef:
        name: {{ include "lovable.appSecretName" . }}
        key: OPENAI_API_KEY
  - name: E2B_API_KEY
    valueFrom:
      secretKeyRef:
        name: {{ include "lovable.appSecretName" . }}
        key: E2B_API_KEY
{{- end }}
