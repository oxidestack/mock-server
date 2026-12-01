{{- define "mock-server.name" -}}
{{- default .Chart.Name .Values.nameOverride | trunc 63 | trimSuffix "-" }}
{{- end }}

{{- /* MockServer's chart calls fullnameOverride releasenameOverride; either is taken. */ -}}
{{- define "mock-server.fullname" -}}
{{- $override := default .Values.fullnameOverride .Values.releasenameOverride }}
{{- if $override }}
{{- $override | trunc 63 | trimSuffix "-" }}
{{- else }}
{{- $name := default .Chart.Name .Values.nameOverride }}
{{- if contains $name .Release.Name }}
{{- .Release.Name | trunc 63 | trimSuffix "-" }}
{{- else }}
{{- printf "%s-%s" .Release.Name $name | trunc 63 | trimSuffix "-" }}
{{- end }}
{{- end }}
{{- end }}

{{- define "mock-server.chart" -}}
{{- printf "%s-%s" .Chart.Name .Chart.Version | replace "+" "_" | trunc 63 | trimSuffix "-" }}
{{- end }}

{{- define "mock-server.selectorLabels" -}}
app.kubernetes.io/name: {{ include "mock-server.name" . }}
app.kubernetes.io/instance: {{ .Release.Name }}
{{- end }}

{{- define "mock-server.labels" -}}
helm.sh/chart: {{ include "mock-server.chart" . }}
{{ include "mock-server.selectorLabels" . }}
app.kubernetes.io/version: {{ .Chart.AppVersion | quote }}
app.kubernetes.io/managed-by: {{ .Release.Service }}
{{- end }}

{{- define "mock-server.image" -}}
{{- if .Values.image.repositoryNameAndTag }}
{{- .Values.image.repositoryNameAndTag }}
{{- else if .Values.image.digest }}
{{- printf "%s@%s" .Values.image.repository .Values.image.digest }}
{{- else }}
{{- printf "%s:%s" .Values.image.repository (default .Chart.AppVersion .Values.image.tag) }}
{{- end }}
{{- end }}

{{- /* The ConfigMap mounted at /config: app.mountedConfigMapName, or <fullname>-config when that is empty. */ -}}
{{- define "mock-server.configMapName" -}}
{{- default (printf "%s-config" (include "mock-server.fullname" .)) .Values.app.mountedConfigMapName }}
{{- end }}

{{- define "mock-server.serverPort" -}}
{{- $port := toString .Values.app.serverPort }}
{{- if not (regexMatch "^[0-9]+$" $port) }}
{{- fail (printf "app.serverPort %q: one port number (the chart's Service and probes need one)" $port) }}
{{- end }}
{{- $port }}
{{- end }}

{{- /* Values of MockServer's chart that name what this image does not have: refused, not silently ignored. */ -}}
{{- define "mock-server.refusals" -}}
{{- if eq .Values.image.variant "graaljs" }}
{{- fail "image.variant graaljs: there is no GraalJS image; JavaScript templates fail as on MockServer's standard image (rewrite them in Velocity or Mustache)" }}
{{- end }}
{{- if .Values.image.snapshot }}
{{- fail "image.snapshot: there is no snapshot image; name one with image.tag or image.repositoryNameAndTag" }}
{{- end }}
{{- if .Values.extensions.classes }}
{{- fail "extensions.classes: Java extension classes do not load in this image; provide them as callback plugins (extensions.volume)" }}
{{- end }}
{{- if .Values.extensions.scanning }}
{{- fail "extensions.scanning: Java extension classes do not load in this image; provide them as callback plugins (extensions.volume)" }}
{{- end }}
{{- if .Values.sidecar.enabled }}
{{- fail "sidecar.enabled: the transparent-proxy sidecar is not in this chart yet" }}
{{- end }}
{{- if .Values.webhook.enabled }}
{{- fail "webhook.enabled: the admission webhook is not in this chart yet" }}
{{- end }}
{{- if and .Values.app.tls.enabled (not .Values.app.tls.create) (not .Values.app.tls.existingSecretName) }}
{{- fail "app.tls.existingSecretName is required when app.tls.enabled is true and app.tls.create is false" }}
{{- end }}
{{- if and .Values.app.tls.enabled .Values.app.tls.create (not (and .Values.app.tls.certificateAuthorityCertificate .Values.app.tls.certificateAuthorityPrivateKey)) }}
{{- fail "app.tls.create needs app.tls.certificateAuthorityCertificate and app.tls.certificateAuthorityPrivateKey (--set-file)" }}
{{- end }}
{{- end }}
